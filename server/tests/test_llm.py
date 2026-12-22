"""LLM Provider 테스트.

- 단위: HTTP를 흉내 낸 전송(MockTransport)으로 스트림 해석, 오류 분류, 설정을 확인한다
- 통합: 로컬 Ollama가 응답할 때만 실제 스트리밍을 확인한다 (`-m ollama`)
"""

from __future__ import annotations

import asyncio
import json
import os
from collections.abc import Callable

import httpx2 as httpx
import pytest

from app.llm import (
    CallStats,
    ChatMessage,
    GenerationParams,
    LLMBadResponse,
    LLMProvider,
    LLMRateLimited,
    LLMSettings,
    LLMTimeout,
    LLMUnavailable,
    complete,
    create_provider,
)
from app.llm.fake import FakeProvider
from app.llm.openai_compat import OpenAICompatProvider

MESSAGES = [ChatMessage(role="user", content="안녕")]


def sse(*chunks: str, usage: dict | None = None, finish: str = "stop") -> bytes:
    lines = [
        "data: " + json.dumps({"choices": [{"index": 0, "delta": {"content": c}, "finish_reason": None}]})
        for c in chunks
    ]
    lines.append("data: " + json.dumps({"choices": [{"index": 0, "delta": {}, "finish_reason": finish}]}))
    if usage:
        lines.append("data: " + json.dumps({"choices": [], "usage": usage}))
    lines.append("data: [DONE]")
    return ("\n\n".join(lines) + "\n\n").encode()


def provider_with(handler: Callable[[httpx.Request], httpx.Response], **kw: object) -> OpenAICompatProvider:
    return OpenAICompatProvider(
        name="test",
        base_url="http://llm.test/v1",
        default_model="m",
        transport=httpx.MockTransport(handler),
        **kw,
    )


async def collect(
    p: LLMProvider, params: GenerationParams | None = None, stats: CallStats | None = None
) -> str:
    return "".join([c async for c in p.stream(MESSAGES, params, stats)])


# ----------------------------------------------------------------------------- 스트림 해석


def test_streams_chunks_and_stats() -> None:
    seen: dict = {}

    def handler(req: httpx.Request) -> httpx.Response:
        seen["url"] = str(req.url)
        seen["body"] = json.loads(req.content)
        seen["auth"] = req.headers.get("authorization")
        body = sse("현재 ", "접속 ", "5명 ※", usage={"prompt_tokens": 7, "completion_tokens": 3})
        return httpx.Response(200, content=body, headers={"content-type": "text/event-stream"})

    p = provider_with(handler)
    stats = CallStats(provider="test", model="m")
    text = asyncio.run(collect(p, GenerationParams(max_tokens=50, temperature=0.3, stop=["\n\n"]), stats))

    assert text == "현재 접속 5명 ※"
    assert seen["url"] == "http://llm.test/v1/chat/completions"
    assert seen["body"]["stream"] is True
    assert seen["body"]["model"] == "m"
    assert seen["body"]["max_tokens"] == 50
    assert seen["body"]["stop"] == ["\n\n"]
    assert seen["body"]["messages"] == [{"role": "user", "content": "안녕"}]
    assert seen["auth"] is None  # Ollama는 키 없음
    assert stats.prompt_tokens == 7 and stats.completion_tokens == 3
    assert stats.finish_reason == "stop"
    assert stats.first_token_ms is not None and stats.total_ms is not None


def test_api_key_header_and_model_override() -> None:
    seen: dict = {}

    def handler(req: httpx.Request) -> httpx.Response:
        seen["auth"] = req.headers.get("authorization")
        seen["model"] = json.loads(req.content)["model"]
        return httpx.Response(200, content=sse("ok"))

    p = provider_with(handler, api_key="sk-test")
    asyncio.run(collect(p, GenerationParams(model="other")))
    assert seen == {"auth": "Bearer sk-test", "model": "other"}


def test_ignores_comments_and_blank_lines() -> None:
    body = b": keep-alive\n\nevent: ping\n\n" + sse("a", "b")
    p = provider_with(lambda req: httpx.Response(200, content=body))
    assert asyncio.run(collect(p)) == "ab"


def test_complete_collects_stream() -> None:
    p = provider_with(lambda req: httpx.Response(200, content=sse("허허. ", "그렇구려.")))
    result = asyncio.run(complete(p, MESSAGES))
    assert result.text == "허허. 그렇구려."
    assert result.stats.model == "m"


# ----------------------------------------------------------------------------- 오류 분류


@pytest.mark.parametrize(
    ("status", "error"),
    [
        (429, LLMRateLimited),
        (500, LLMUnavailable),
        (503, LLMUnavailable),
        (400, LLMBadResponse),
        (404, LLMBadResponse),
    ],
)
def test_status_errors(status: int, error: type[Exception]) -> None:
    p = provider_with(lambda req: httpx.Response(status, text="nope"))
    with pytest.raises(error):
        asyncio.run(collect(p))


def test_connect_error_is_unavailable() -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=req)

    with pytest.raises(LLMUnavailable) as e:
        asyncio.run(collect(provider_with(handler)))
    assert e.value.retryable


def test_timeout_is_timeout() -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=req)

    with pytest.raises(LLMTimeout):
        asyncio.run(collect(provider_with(handler)))


def test_error_inside_stream() -> None:
    body = sse("반쯤")[: -len(b"data: [DONE]\n\n")] + b'data: {"error": {"message": "model crashed"}}\n\n'
    with pytest.raises(LLMUnavailable):
        asyncio.run(collect(provider_with(lambda req: httpx.Response(200, content=body))))


def test_garbage_in_stream() -> None:
    with pytest.raises(LLMBadResponse):
        asyncio.run(collect(provider_with(lambda req: httpx.Response(200, content=b"data: {not json\n\n"))))


def test_stats_finished_even_on_error() -> None:
    stats = CallStats(provider="test", model="m")
    with pytest.raises(LLMBadResponse):
        asyncio.run(collect(provider_with(lambda req: httpx.Response(400)), stats=stats))
    assert stats.total_ms is not None


# ----------------------------------------------------------------------------- 가짜 Provider


def test_fake_provider_scripted() -> None:
    fake = FakeProvider(["가나다라마", LLMUnavailable("down")], chunk_size=2)
    assert isinstance(fake, LLMProvider)
    assert asyncio.run(collect(fake)) == "가나다라마"
    with pytest.raises(LLMUnavailable):
        asyncio.run(collect(fake))
    assert len(fake.calls) == 2


# ----------------------------------------------------------------------------- 설정


def test_settings_default_is_ollama() -> None:
    s = LLMSettings.from_env({})
    assert s.provider == "ollama"
    assert s.resolved_base_url == "http://localhost:11434/v1"
    assert s.resolved_model == "qwen2.5:3b"


def test_settings_from_env() -> None:
    s = LLMSettings.from_env(
        {
            "LLM_PROVIDER": "openai_compatible",
            "LLM_BASE_URL": "https://x/v1",
            "LLM_MODEL": "m",
            "LLM_API_KEY": "sk-secret-123",
        }
    )
    assert s.provider == "openai_compatible"
    assert s.api_key is not None and s.api_key.get_secret_value() == "sk-secret-123"
    assert "sk-secret-123" not in repr(s)  # 키가 로그에 찍히지 않는다


def test_settings_remote_requires_url_and_model() -> None:
    with pytest.raises(ValueError, match="LLM_BASE_URL"):
        LLMSettings.from_env({"LLM_PROVIDER": "openai_compatible"})


def test_settings_rejects_unknown_provider() -> None:
    with pytest.raises(ValueError):
        LLMSettings.from_env({"LLM_PROVIDER": "chatgpt"})


def test_empty_api_key_means_none() -> None:
    assert LLMSettings.from_env({"LLM_API_KEY": ""}).api_key is None


def test_factory() -> None:
    assert isinstance(create_provider(LLMSettings(provider="fake")), FakeProvider)
    p = create_provider(LLMSettings(provider="ollama"))
    assert isinstance(p, OpenAICompatProvider) and p.default_model == "qwen2.5:3b"
    asyncio.run(p.aclose())


# ----------------------------------------------------------------------------- 통합 (로컬 Ollama)


def _ollama_ready(base: str) -> bool:
    try:
        return httpx.get(base.removesuffix("/v1") + "/api/version", timeout=2).status_code == 200
    except httpx.HTTPError:
        return False


@pytest.mark.ollama
def test_ollama_streams() -> None:
    settings = LLMSettings.from_env(
        {k: v for k, v in os.environ.items() if k.startswith("LLM_")} | {"LLM_PROVIDER": "ollama"}
    )
    if not _ollama_ready(settings.resolved_base_url):
        pytest.skip("Ollama가 응답하지 않음")
    provider = create_provider(settings)

    async def run() -> tuple[list[str], CallStats]:
        stats = CallStats(provider=provider.name, model=provider.default_model)
        params = GenerationParams(max_tokens=30, temperature=0, timeout_sec=300)
        chunks = [c async for c in provider.stream(MESSAGES, params, stats)]
        await provider.aclose()
        return chunks, stats

    chunks, stats = asyncio.run(run())
    assert len(chunks) > 1, "조각이 여러 개로 와야 스트리밍"
    assert "".join(chunks).strip()
    assert stats.first_token_ms is not None and stats.first_token_ms < stats.total_ms


def test_deploy_warnings_flag_risky_settings():
    from app.llm.settings import LLMSettings

    assert LLMSettings().deploy_warnings() == []  # 로컬 Ollama
    remote = LLMSettings(provider="openai_compatible", base_url="https://x/v1", model="m")
    w = remote.deploy_warnings()
    assert any("LLM_API_KEY" in x for x in w) and any("LLM_PRICE_" in x for x in w)
    paid_no_cap = remote.model_copy(update={"price_in_per_1k": 0.001})
    assert any("LLM_DAILY_COST_LIMIT_USD=0" in x for x in paid_no_cap.deploy_warnings())
    ok = LLMSettings(
        provider="openai_compatible",
        base_url="https://x/v1",
        model="m",
        api_key="k",
        price_in_per_1k=0.001,
        daily_cost_limit_usd=1.0,
    )
    assert ok.deploy_warnings() == []
    assert "k" not in " ".join(ok.deploy_warnings())
