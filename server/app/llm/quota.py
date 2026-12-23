"""무료 한도를 아껴 쓴다: 판·막·출처별 호출 수와, 막혔을 때 잠시 부르지 않는 차단기.

넘치거나 막히면 LLMBudgetExceeded를 던지고, 부르는 쪽은 늘 하던 대로 써 둔 대사로 넘어간다.
AI 없이도 끝까지 갈 수 있어야 하므로 여기서 게임 진행을 막는 일은 없다.
"""

from __future__ import annotations

import os
import time
from collections import OrderedDict
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from app.llm.base import LLMDailyLimit, LLMError
from app.llm.gateway import LLMBudgetExceeded, utc_today

SOURCES_KEEP = 10_000


def _utc_now() -> datetime:
    return datetime.now(UTC)


@dataclass
class Breaker:
    """이어서 실패하면 cooldown 동안, 하루 몫을 다 썼으면 다음 00:00 UTC까지 부르지 않는다."""

    failures: int = 3
    cooldown_sec: float = 600.0
    now: Callable[[], float] = time.monotonic
    utc_now: Callable[[], datetime] = _utc_now
    _failed: int = 0
    _until: float = 0.0
    _day_until: datetime | None = None

    @property
    def open(self) -> bool:
        if self._day_until is not None:
            if self.utc_now() < self._day_until:
                return True
            self._day_until = None
        return self.now() < self._until

    def ok(self) -> None:
        self._failed = 0

    def fail(self, error: LLMError) -> None:
        if isinstance(error, LLMDailyLimit):
            day = self.utc_now().replace(hour=0, minute=0, second=0, microsecond=0)
            self._day_until = day + timedelta(days=1)
            return
        self._failed += 1
        if self.failures > 0 and self._failed >= self.failures:
            self._until = self.now() + self.cooldown_sec
            self._failed = 0  # 쉬고 나면 다시 처음부터 센다


@dataclass(frozen=True)
class QuotaLimits:
    """0이면 그 제한은 없다."""

    per_act: int = 0
    per_game: int = 0
    per_source_day: int = 0

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None, *, limited: bool = False) -> QuotaLimits:
        """limited=True(배포 Provider)면 기본값이 켜져 있다. 로컬 모델은 공짜라 기본이 제한 없음."""
        src = os.environ if env is None else env

        def get(key: str, default: int) -> int:
            raw = src.get(key, "").strip()
            return int(raw) if raw else (default if limited else 0)

        return cls(get("AI_CALLS_PER_ACT", 8), get("AI_CALLS_PER_GAME", 30), get("AI_CALLS_PER_IP_DAY", 90))


@dataclass
class CallQuota:
    limits: QuotaLimits = field(default_factory=QuotaLimits)
    breaker: Breaker = field(default_factory=Breaker)
    today: Callable[[], str] = utc_today
    off: bool = False  # 모델 없이 운영한다. 고장이나 한도가 아니므로 전화선은 멀쩡하다
    _day: str = ""
    _by_source: OrderedDict[str, int] = field(default_factory=OrderedDict)

    def _source_calls(self, source: str | None) -> int:
        day = self.today()
        if day != self._day:
            self._day = day
            self._by_source.clear()
        return self._by_source.get(source or "", 0)

    def blocked(self, calls_by_act: Mapping[int, int], act: int, source: str | None) -> str | None:
        """지금 부르면 안 되는 까닭. 불러도 되면 None."""
        lim = self.limits
        if self.breaker.open:
            return "차단 중"
        if lim.per_act and calls_by_act.get(act, 0) >= lim.per_act:
            return "막 호출 상한"
        if lim.per_game and sum(calls_by_act.values()) >= lim.per_game:
            return "판 호출 상한"
        if lim.per_source_day and source and self._source_calls(source) >= lim.per_source_day:
            return "출처 하루 상한"
        return None

    def spend(self, calls_by_act: dict[int, int], act: int, source: str | None) -> None:
        """부르기 직전에 센다 (재시도·실패도 한 번이다). 못 부르면 LLMBudgetExceeded."""
        why = "꺼 둠" if self.off else self.blocked(calls_by_act, act, source)
        if why is not None:
            raise LLMBudgetExceeded(why)
        calls_by_act[act] = calls_by_act.get(act, 0) + 1
        if source:
            self._by_source[source] = self._source_calls(source) + 1
            self._by_source.move_to_end(source)
            while len(self._by_source) > SOURCES_KEEP:
                self._by_source.popitem(last=False)
