"""설정 → Provider."""

from __future__ import annotations

from typing import TYPE_CHECKING

from app.llm.base import LLMProvider, LLMUnavailable
from app.llm.fake import FakeProvider
from app.llm.gateway import GatewayConfig, LLMGateway, utc_today
from app.llm.openai_compat import OpenAICompatProvider
from app.llm.settings import LLMSettings

if TYPE_CHECKING:
    from app.llm.calllog import CallLog


def create_gateway(settings: LLMSettings | None = None, call_log: CallLog | None = None) -> LLMGateway:
    """주 Provider + (설정돼 있으면) 대체 Provider, 작업별 모델, 비용 상한을 묶는다.

    call_log가 있으면 호출을 llm_calls에 남기고, 오늘 쓴 비용을 이어받는다 (재시작해도 하루 상한 유지).
    """
    settings = settings or LLMSettings.from_env()
    providers = [create_provider(settings)]
    if settings.fallback_provider:
        providers.append(
            create_provider(
                settings.model_copy(
                    update={
                        "provider": settings.fallback_provider,
                        "base_url": settings.fallback_base_url,
                        "model": settings.fallback_model,
                        "api_key": settings.fallback_api_key,
                        "extra_body": {},
                    }
                )
            )
        )
    config = GatewayConfig(
        model_by_task={"classify": settings.model_small, "summary": settings.model_small},
        session_call_limit=settings.session_call_limit,
        daily_cost_limit_usd=settings.daily_cost_limit_usd,
        price_in_per_1k=settings.price_in_per_1k,
        price_out_per_1k=settings.price_out_per_1k,
    )
    if call_log is None:
        return LLMGateway(providers, config)
    return LLMGateway(providers, config, spent_today=call_log.spent_on(utc_today()), sink=call_log)


def create_provider(settings: LLMSettings | None = None) -> LLMProvider:
    settings = settings or LLMSettings.from_env()
    match settings.provider:
        case "fake":
            return FakeProvider()
        case "none":
            return FakeProvider([LLMUnavailable("꺼 둠")], name="none", default_model="none")
        case "ollama" | "openai_compatible":
            return OpenAICompatProvider(
                name=settings.provider,
                base_url=settings.resolved_base_url,
                default_model=settings.resolved_model,
                api_key=settings.api_key.get_secret_value() if settings.api_key else None,
                timeout_sec=settings.timeout_sec,
                extra_body=settings.extra_body,
            )
