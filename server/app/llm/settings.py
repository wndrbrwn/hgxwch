"""LLM 설정. 환경변수(.env)에서 읽는다. API 키는 코드에 두지 않는다."""

from __future__ import annotations

import json
import os
from collections.abc import Mapping
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr, model_validator

ProviderKind = Literal["ollama", "openai_compatible", "fake", "none"]  # none: 아예 부르지 않고 써 둔 대사만

OLLAMA_DEFAULT_URL = "http://localhost:11434/v1"
OLLAMA_DEFAULT_MODEL = "qwen2.5:3b"


class LLMSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    provider: ProviderKind = "ollama"
    base_url: str | None = None
    model: str | None = None
    api_key: SecretStr | None = None
    timeout_sec: float = Field(60.0, gt=0)
    # 요청 본문에 그대로 더할 JSON (예: 생각 과정 끄기). 모델마다 달라서 코드에 박지 않는다
    extra_body: dict[str, Any] = {}
    # 작업별 모델 (없으면 model). 분류·요약은 소형, NPC 대사는 중형
    model_small: str | None = None
    # 비용 제어. 가격은 1000토큰당 달러. 로컬 Provider는 0
    session_call_limit: int = Field(300, ge=1)
    daily_cost_limit_usd: float = Field(0.0, ge=0)
    price_in_per_1k: float = Field(0.0, ge=0)
    price_out_per_1k: float = Field(0.0, ge=0)
    # 대체 Provider (주 Provider가 재시도할 만한 오류를 낼 때). 비우면 없음
    fallback_provider: ProviderKind | None = None
    fallback_base_url: str | None = None
    fallback_model: str | None = None
    fallback_api_key: SecretStr | None = None

    @model_validator(mode="after")
    def _required_for_remote(self) -> LLMSettings:
        if self.provider == "openai_compatible":
            missing = [n for n in ("base_url", "model") if not getattr(self, n)]
            if missing:
                names = ", ".join("LLM_" + m.upper() for m in missing)
                raise ValueError(f"LLM_PROVIDER=openai_compatible이면 필요: {names}")
        return self

    def deploy_warnings(self) -> list[str]:
        """시작은 되지만 배포에서 문제가 될 설정. 서버 시작 때 로그로 남긴다 (값은 찍지 않는다)."""
        out: list[str] = []
        paid = self.price_in_per_1k > 0 or self.price_out_per_1k > 0
        if self.provider == "fake":
            out.append("LLM_PROVIDER=fake: NPC가 실제로 대답하지 않는다")
        if self.provider == "openai_compatible" and self.api_key is None:
            out.append("LLM_API_KEY가 비어 있다 (키 없는 주소가 아니면 모든 대사가 대체 대사가 된다)")
        if paid and self.daily_cost_limit_usd == 0:
            out.append("LLM_PRICE_*가 있는데 LLM_DAILY_COST_LIMIT_USD=0: 첫 유료 호출 뒤 바로 대체 대사 모드")
        if self.provider == "openai_compatible" and not paid:
            out.append("LLM_PRICE_*가 0: 비용을 세지 않아 하루 상한이 작동하지 않는다 (무료 Provider면 무시)")
        if self.fallback_provider == "openai_compatible" and self.fallback_api_key is None:
            out.append("LLM_FALLBACK_API_KEY가 비어 있다")
        return out

    @property
    def resolved_base_url(self) -> str:
        return self.base_url or OLLAMA_DEFAULT_URL

    @property
    def resolved_model(self) -> str:
        return self.model or OLLAMA_DEFAULT_MODEL

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> LLMSettings:
        env = os.environ if env is None else env

        def get(key: str) -> str | None:
            value = env.get(key, "").strip()
            return value or None

        data: dict[str, object] = {
            "provider": get("LLM_PROVIDER") or "ollama",
            "base_url": get("LLM_BASE_URL"),
            "model": get("LLM_MODEL"),
            "api_key": get("LLM_API_KEY"),
        }
        for field_name, key in (
            ("timeout_sec", "LLM_TIMEOUT_SEC"),
            ("model_small", "LLM_MODEL_SMALL"),
            ("session_call_limit", "LLM_SESSION_CALL_LIMIT"),
            ("daily_cost_limit_usd", "LLM_DAILY_COST_LIMIT_USD"),
            ("price_in_per_1k", "LLM_PRICE_IN_PER_1K"),
            ("price_out_per_1k", "LLM_PRICE_OUT_PER_1K"),
            ("fallback_provider", "LLM_FALLBACK_PROVIDER"),
            ("fallback_base_url", "LLM_FALLBACK_BASE_URL"),
            ("fallback_model", "LLM_FALLBACK_MODEL"),
            ("fallback_api_key", "LLM_FALLBACK_API_KEY"),
        ):
            if (value := get(key)) is not None:
                data[field_name] = value
        if (extra := get("LLM_EXTRA_BODY")) is not None:
            data["extra_body"] = json.loads(extra)
        return cls.model_validate(data)
