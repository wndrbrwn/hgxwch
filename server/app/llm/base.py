"""LLM Provider 추상화.

- 게임 코드는 이 인터페이스만 쓴다. Ollama ↔ 배포 Provider 교체는 설정(.env)으로만 한다.
- Provider는 "말을 만들어 주는 것"까지만 한다. 검증·판정·상태 변경은 하지 않는다 (CLAUDE.md 원칙 1·2).
- 오류는 LLMError 계열로 통일해, 호출하는 쪽이 대체 Provider나 fallback 대사로 넘어갈 수 있게 한다.
"""

from __future__ import annotations

import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Literal, Protocol, runtime_checkable

from pydantic import BaseModel, ConfigDict, Field

Role = Literal["system", "user", "assistant"]


class ChatMessage(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    role: Role
    content: str


class GenerationParams(BaseModel):
    """한 번의 호출 설정. 대화방 대사는 짧으므로 max_tokens 기본값도 작게 둔다."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    model: str | None = Field(None, description="없으면 Provider 기본 모델")
    temperature: float = Field(0.8, ge=0, le=2)
    max_tokens: int = Field(120, ge=1, le=2048)
    stop: list[str] = []
    timeout_sec: float | None = Field(None, gt=0, description="없으면 Provider 기본값")


@dataclass
class CallStats:
    """한 번의 호출 측정값. 이후 llm_calls 테이블 기록에 쓴다 (architecture 7장)."""

    provider: str
    model: str
    started_at: float = field(default_factory=time.monotonic)
    first_token_ms: float | None = None
    total_ms: float | None = None
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    finish_reason: str | None = None

    def mark_token(self) -> None:
        if self.first_token_ms is None:
            self.first_token_ms = (time.monotonic() - self.started_at) * 1000

    def finish(self) -> None:
        self.total_ms = (time.monotonic() - self.started_at) * 1000


@dataclass
class Completion:
    text: str
    stats: CallStats


# ----------------------------------------------------------------------------- 오류


class LLMError(Exception):
    """모든 LLM 오류의 부모. 호출하는 쪽은 이것만 잡아도 fallback으로 넘어갈 수 있다."""

    retryable: bool = False


class LLMUnavailable(LLMError):
    """연결 실패, 서버 다운, 5xx. 대체 Provider로 넘어갈 만한 오류."""

    retryable = True


class LLMTimeout(LLMError):
    retryable = True


class LLMRateLimited(LLMError):
    retryable = True


class LLMDailyLimit(LLMError):
    """무료 하루 몫을 다 썼다. 날짜(UTC)가 바뀔 때까지 다시 불러도 소용없다."""

    retryable = True  # 다른 Provider가 있으면 그쪽으로는 넘어갈 수 있다


class LLMBadResponse(LLMError):
    """요청 거부(4xx)나 해석할 수 없는 응답. 같은 요청을 다시 보내도 소용없다."""


# ----------------------------------------------------------------------------- 인터페이스


@runtime_checkable
class LLMProvider(Protocol):
    name: str
    default_model: str

    def stream(
        self,
        messages: list[ChatMessage],
        params: GenerationParams | None = None,
        stats: CallStats | None = None,
    ) -> AsyncIterator[str]:
        """글자 조각을 생성되는 대로 내보낸다. stats를 주면 측정값을 채운다."""
        ...

    async def aclose(self) -> None: ...


async def complete(
    provider: LLMProvider, messages: list[ChatMessage], params: GenerationParams | None = None
) -> Completion:
    """스트림을 끝까지 모아 한 번에 받는다 (분류, 요약처럼 흘려보낼 필요가 없는 작업용)."""
    model = (params.model if params else None) or provider.default_model
    stats = CallStats(provider=provider.name, model=model)
    parts = [chunk async for chunk in provider.stream(messages, params, stats)]
    return Completion(text="".join(parts), stats=stats)
