"""OpenAI 호환 Chat Completions Provider.

Ollama(`/v1`)와 OpenAI 호환 API를 내는 배포 Provider를 같은 코드로 쓴다.
SDK 없이 HTTP만 쓴다 (의존성 최소화).
"""

from __future__ import annotations

import json
import re
from collections.abc import AsyncIterator
from typing import Any

import httpx2 as httpx

from app.llm.base import (
    CallStats,
    ChatMessage,
    GenerationParams,
    LLMBadResponse,
    LLMDailyLimit,
    LLMError,
    LLMRateLimited,
    LLMTimeout,
    LLMUnavailable,
)


class OpenAICompatProvider:
    def __init__(
        self,
        *,
        name: str,
        base_url: str,
        default_model: str,
        api_key: str | None = None,
        timeout_sec: float = 60.0,
        connect_timeout_sec: float = 5.0,
        extra_body: dict[str, Any] | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.name = name
        self.default_model = default_model
        self._timeout_sec = timeout_sec
        self._extra_body = extra_body or {}  # 모델마다 다른 설정 (생각 과정 끄기 등)
        self._connect_timeout_sec = connect_timeout_sec
        headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
        self._client = httpx.AsyncClient(
            base_url=base_url.rstrip("/"),
            headers=headers,
            transport=transport,
            timeout=self._timeout(timeout_sec),
        )

    def _timeout(self, read_sec: float) -> httpx.Timeout:
        # read는 "다음 조각까지 기다리는 시간". 로컬 모델은 첫 로딩이 느리다
        return httpx.Timeout(read_sec, connect=self._connect_timeout_sec)

    async def aclose(self) -> None:
        await self._client.aclose()

    def _payload(self, messages: list[ChatMessage], params: GenerationParams, model: str) -> dict[str, Any]:
        payload: dict[str, Any] = {
            **self._extra_body,
            "model": model,
            "messages": [m.model_dump() for m in messages],
            "temperature": params.temperature,
            "max_tokens": params.max_tokens,
            "stream": True,
            "stream_options": {"include_usage": True},
        }
        if params.stop:
            payload["stop"] = params.stop
        return payload

    async def stream(
        self,
        messages: list[ChatMessage],
        params: GenerationParams | None = None,
        stats: CallStats | None = None,
    ) -> AsyncIterator[str]:
        params = params or GenerationParams()
        model = params.model or self.default_model
        stats = stats or CallStats(provider=self.name, model=model)
        timeout = self._timeout(params.timeout_sec or self._timeout_sec)
        try:
            async with self._client.stream(
                "POST", "/chat/completions", json=self._payload(messages, params, model), timeout=timeout
            ) as response:
                if response.status_code != 200:
                    await response.aread()
                    raise _status_error(response)
                async for line in response.aiter_lines():
                    chunk = _parse_sse_line(line, stats)
                    if chunk is None:
                        continue
                    if chunk == _DONE:
                        break
                    stats.mark_token()
                    yield chunk
        except httpx.TimeoutException as e:
            raise LLMTimeout(f"{self.name}: 시간 초과 ({type(e).__name__})") from e
        except httpx.TransportError as e:
            raise LLMUnavailable(f"{self.name}: 연결 실패 ({type(e).__name__})") from e
        finally:
            stats.finish()


_DONE = "\x00done"


def _parse_sse_line(line: str, stats: CallStats) -> str | None:
    """SSE 한 줄 → 글자 조각. 내보낼 게 없으면 None, 끝이면 _DONE."""
    line = line.strip()
    if not line.startswith("data:"):
        return None  # 빈 줄, 주석(:), event: 등
    data = line[5:].strip()
    if data == "[DONE]":
        return _DONE
    try:
        obj = json.loads(data)
    except json.JSONDecodeError as e:
        raise LLMBadResponse(f"해석할 수 없는 스트림 조각: {data[:80]!r}") from e
    if "error" in obj:
        raise LLMUnavailable(f"스트림 중 오류: {str(obj['error'])[:200]}")
    usage = obj.get("usage")
    if usage:
        stats.prompt_tokens = usage.get("prompt_tokens")
        stats.completion_tokens = usage.get("completion_tokens")
    choices = obj.get("choices") or []
    if not choices:
        return None
    choice = choices[0]
    if choice.get("finish_reason"):
        stats.finish_reason = choice["finish_reason"]
    content = (choice.get("delta") or {}).get("content")
    return content or None


# Workers AI 내부 코드 3036: 하루 무료 할당을 다 썼다 (3040은 잠깐 붐비는 것이라 다르다)
_DAILY_LIMIT = re.compile(r"\b3036\b|daily free allocation", re.IGNORECASE)


def _status_error(response: httpx.Response) -> LLMError:
    code = response.status_code
    body = response.text[:200]
    if code == 429 and _DAILY_LIMIT.search(response.text):
        return LLMDailyLimit(f"하루 무료 몫을 다 씀 (429): {body}")
    if code == 408:
        return LLMTimeout(f"시간 초과 (408): {body}")
    if code == 429:
        return LLMRateLimited(f"요청 제한 (429): {body}")
    if code >= 500:
        return LLMUnavailable(f"서버 오류 ({code}): {body}")
    return LLMBadResponse(f"요청 거부 ({code}): {body}")
