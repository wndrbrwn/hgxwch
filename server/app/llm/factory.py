"""설정 → Provider."""

from __future__ import annotations

from app.llm.base import LLMProvider
from app.llm.fake import FakeProvider
from app.llm.openai_compat import OpenAICompatProvider
from app.llm.settings import LLMSettings


def create_provider(settings: LLMSettings | None = None) -> LLMProvider:
    settings = settings or LLMSettings.from_env()
    match settings.provider:
        case "fake":
            return FakeProvider()
        case "ollama" | "openai_compatible":
            return OpenAICompatProvider(
                name=settings.provider,
                base_url=settings.resolved_base_url,
                default_model=settings.resolved_model,
                api_key=settings.api_key.get_secret_value() if settings.api_key else None,
                timeout_sec=settings.timeout_sec,
            )
