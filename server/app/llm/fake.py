"""테스트·오프라인 개발용 Provider. 정해 둔 응답을 조각내어 돌려준다."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Sequence

from app.llm.base import CallStats, ChatMessage, GenerationParams, LLMError


class FakeProvider:
    def __init__(
        self,
        responses: Sequence[str | LLMError] = ("...",),
        *,
        chunk_size: int = 3,
        delay_sec: float = 0.0,
        name: str = "fake",
        default_model: str = "fake",
    ) -> None:
        self.name = name
        self.default_model = default_model
        self._responses = list(responses)
        self._chunk_size = chunk_size
        self._delay_sec = delay_sec
        self.calls: list[tuple[list[ChatMessage], GenerationParams]] = []

    async def stream(
        self,
        messages: list[ChatMessage],
        params: GenerationParams | None = None,
        stats: CallStats | None = None,
    ) -> AsyncIterator[str]:
        params = params or GenerationParams()
        stats = stats or CallStats(provider=self.name, model=params.model or self.default_model)
        # 응답 목록을 차례로 쓰고, 다 쓰면 마지막 것을 반복한다
        response = self._responses[min(len(self.calls), len(self._responses) - 1)]
        self.calls.append((messages, params))
        try:
            if isinstance(response, LLMError):
                raise response
            for i in range(0, len(response), self._chunk_size):
                if self._delay_sec:
                    await asyncio.sleep(self._delay_sec)
                stats.mark_token()
                yield response[i : i + self._chunk_size]
            stats.finish_reason = "stop"
        finally:
            stats.finish()

    async def aclose(self) -> None:
        return None
