"""모델 라우팅, 캐싱, 비용 상한, 대체 Provider (architecture 5.8).

- 작업 종류마다 모델을 고른다 (분류·요약은 소형, NPC 대사는 중형). 규칙 판정에는 LLM을 쓰지 않는다.
- 세션당 호출 상한, 하루 비용 상한을 넘으면 LLMBudgetExceeded를 던진다. 호출하는 쪽은 기존 LLMError 처리대로
  fallback 대사로 넘어간다 (fallback 모드).
- 같은 NPC + 같은 상태 + 같은 질문이면 캐시된 원문을 돌려준다.
  캐시는 검증 전의 원문이므로 검증기는 그대로 거친다.
  검증에 실패한 원문은 `invalidate`로 지운다.
- 하루 비용은 UTC 날짜가 바뀌면 0부터 다시 센다.
  재시작해도 이어지게 하려면 `spent_today`로 오늘 쓴 비용을 넘긴다.
- 호출 기록은 `sink`로 내보낸다 (llm_calls 테이블, `app.llm.calllog`).
- Provider가 재시도할 만한 오류(연결 실패, 시간 초과, 한도 초과)를 내면 다음 Provider로 넘어간다.
"""

from __future__ import annotations

import hashlib
import logging
import re
import time
from collections import OrderedDict, deque
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Literal

from app.llm.base import (
    CallStats,
    ChatMessage,
    Completion,
    GenerationParams,
    LLMError,
    LLMProvider,
    complete,
)

Task = Literal["npc", "classify", "summary"]
SESSION_CALLS_KEEP = 4096  # 세션 저장소 상한(SESSION_MAX 기본 500)보다 넉넉하게

log = logging.getLogger(__name__)


def utc_today() -> str:
    return datetime.now(UTC).date().isoformat()


class LLMBudgetExceeded(LLMError):
    """상한을 넘었다. 같은 요청을 다시 보내도 소용없으므로 retryable이 아니다."""


@dataclass(frozen=True)
class GatewayConfig:
    model_by_task: dict[str, str | None] = field(default_factory=dict)  # 없으면 Provider 기본 모델
    session_call_limit: int = 300
    daily_cost_limit_usd: float = 0.0  # 0이면 유료 호출 금지 (비용이 0인 Provider만 계속 쓴다)
    price_in_per_1k: float = 0.0
    price_out_per_1k: float = 0.0
    cache_size: int = 512
    cache_ttl_sec: float = 600.0


@dataclass
class CallRecord:
    """호출 한 건의 기록. 세션당 비용 측정과 관리자 화면에 쓴다 (architecture 7장)."""

    task: str
    session_id: str
    provider: str
    model: str
    prompt_tokens: int
    completion_tokens: int
    cost_usd: float
    total_ms: float | None
    cached: bool = False
    error: str | None = None
    first_token_ms: float | None = None


def normalize_question(text: str) -> str:
    return re.sub(r"[\s.,!?~ㅋㅎㅠㅜ…]+", " ", text).strip().lower()


def cache_key(task: str, npc_id: str, state: Sequence[str], question: str) -> str:
    raw = "|".join([task, npc_id, *sorted(state), normalize_question(question)])
    return hashlib.sha1(raw.encode()).hexdigest()


def _estimate_tokens(text: str) -> int:
    return max(1, len(text) // 2)  # 한국어는 대략 글자당 0.5~1토큰. 상한 계산용 어림값


class LLMGateway:
    def __init__(
        self,
        providers: Sequence[LLMProvider],
        config: GatewayConfig | None = None,
        now: Callable[[], float] = time.monotonic,
        *,
        today: Callable[[], str] | None = None,
        spent_today: float = 0.0,
        sink: Callable[[CallRecord], None] | None = None,
    ) -> None:
        if not providers:
            raise ValueError("Provider가 하나는 있어야 한다")
        self._providers = list(providers)
        self.config = config or GatewayConfig()
        self._now = now
        self._cache: OrderedDict[str, tuple[float, str]] = OrderedDict()
        # 세션별 호출 수. 사라진 세션 몫이 끝없이 쌓이지 않게 최근에 부른 세션만 남긴다
        self._session_calls: OrderedDict[str, int] = OrderedDict()
        self._today = today or utc_today
        self._day = self._today()
        self.spent_usd = spent_today  # 오늘(UTC) 쓴 비용
        self._sink = sink
        self.calls: deque[CallRecord] = deque(maxlen=2000)

    # ------------------------------------------------------------------ 상태

    @property
    def fallback_mode(self) -> bool:
        return self._over_daily_limit()

    def session_calls(self, session_id: str) -> int:
        return self._session_calls.get(session_id, 0)

    def session_cost(self, session_id: str) -> float:
        return sum(c.cost_usd for c in self.calls if c.session_id == session_id)

    def _roll_day(self) -> None:
        day = self._today()
        if day != self._day:
            self._day = day
            self.spent_usd = 0.0

    def _over_daily_limit(self) -> bool:
        self._roll_day()
        limit = self.config.daily_cost_limit_usd
        return self.spent_usd >= limit and (limit > 0 or self.spent_usd > 0)

    # ------------------------------------------------------------------ 캐시

    def invalidate(self, key: str) -> None:
        self._cache.pop(key, None)

    def is_cached(self, key: str | None) -> bool:
        return key is not None and self._cache_get(key) is not None

    def _cache_get(self, key: str) -> str | None:
        hit = self._cache.get(key)
        if hit is None:
            return None
        stamp, text = hit
        if self._now() - stamp > self.config.cache_ttl_sec:
            del self._cache[key]
            return None
        self._cache.move_to_end(key)
        return text

    def _cache_put(self, key: str, text: str) -> None:
        self._cache[key] = (self._now(), text)
        self._cache.move_to_end(key)
        while len(self._cache) > self.config.cache_size:
            self._cache.popitem(last=False)

    # ------------------------------------------------------------------ 호출

    async def run(
        self,
        task: Task,
        session_id: str,
        messages: list[ChatMessage],
        params: GenerationParams | None = None,
        *,
        key: str | None = None,
    ) -> Completion:
        """상한 → 캐시 → Provider 순으로 시도한다. 상한을 넘으면 LLMBudgetExceeded."""
        if key is not None and (text := self._cache_get(key)) is not None:
            return self._cached(task, session_id, text)  # 캐시는 비용도 호출 수도 쓰지 않는다
        if self._over_daily_limit():
            raise LLMBudgetExceeded("하루 비용 상한")
        if self.session_calls(session_id) >= self.config.session_call_limit:
            raise LLMBudgetExceeded("세션 호출 상한")
        params = self._routed(task, params)
        self._session_calls[session_id] = self.session_calls(session_id) + 1
        self._session_calls.move_to_end(session_id)
        while len(self._session_calls) > SESSION_CALLS_KEEP:
            self._session_calls.popitem(last=False)
        last: LLMError | None = None
        for provider in self._providers:
            try:
                done = await complete(provider, messages, params)
            except LLMError as e:
                self._record(task, session_id, provider, params, messages, "", None, error=type(e).__name__)
                last = e
                if not e.retryable:
                    raise
                continue
            self._record(task, session_id, provider, params, messages, done.text, done.stats)
            if key is not None:
                self._cache_put(key, done.text)
            return done
        assert last is not None
        raise last

    async def warm(self, messages: list[ChatMessage]) -> None:
        """로컬 모델이 앞부분을 미리 읽게 한다. 대사가 아니므로 호출 수·비용·기록에 넣지 않는다."""
        params = self._routed("npc", GenerationParams(max_tokens=1, timeout_sec=180))
        await complete(self._providers[0], messages, params)

    async def load(self) -> None:
        """로컬 모델을 메모리에 올린다. 느린 PC에서는 몇 분 걸린다. 끊으면 적재가 취소되므로 길게 기다린다."""
        params = self._routed("npc", GenerationParams(max_tokens=1, timeout_sec=600))
        await complete(self._providers[0], [ChatMessage(role="user", content=".")], params)

    def _routed(self, task: Task, params: GenerationParams | None) -> GenerationParams:
        params = params or GenerationParams()
        model = self.config.model_by_task.get(task)
        return params.model_copy(update={"model": model}) if model and params.model is None else params

    def _cached(self, task: str, session_id: str, text: str) -> Completion:
        stats = CallStats(provider="cache", model="cache")
        stats.finish()
        self._append(CallRecord(task, session_id, "cache", "cache", 0, 0, 0.0, 0.0, cached=True))
        return Completion(text=text, stats=stats)

    def _record(
        self,
        task: str,
        session_id: str,
        provider: LLMProvider,
        params: GenerationParams,
        messages: list[ChatMessage],
        text: str,
        stats: object | None,
        error: str | None = None,
    ) -> None:
        pt = getattr(stats, "prompt_tokens", None) or _estimate_tokens("".join(m.content for m in messages))
        ct = (getattr(stats, "completion_tokens", None) or _estimate_tokens(text)) if text else 0
        cost = (
            0.0
            if error
            else pt / 1000 * self.config.price_in_per_1k + ct / 1000 * self.config.price_out_per_1k
        )
        self._roll_day()
        self.spent_usd += cost
        self._append(
            CallRecord(
                task,
                session_id,
                provider.name,
                params.model or provider.default_model,
                pt,
                ct,
                cost,
                getattr(stats, "total_ms", None),
                error=error,
                first_token_ms=getattr(stats, "first_token_ms", None),
            )
        )

    def _append(self, record: CallRecord) -> None:
        self.calls.append(record)
        if self._sink is not None:
            try:
                self._sink(record)
            except Exception:  # 기록 실패로 게임이 멈추면 안 된다
                log.exception("llm_calls 기록 실패")

    async def aclose(self) -> None:
        for p in self._providers:
            await p.aclose()
