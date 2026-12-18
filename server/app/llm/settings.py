"""LLM 설정. 환경변수(.env)에서 읽는다. API 키는 코드에 두지 않는다."""

from __future__ import annotations

import os
from collections.abc import Mapping
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr, model_validator

ProviderKind = Literal["ollama", "openai_compatible", "fake"]

OLLAMA_DEFAULT_URL = "http://localhost:11434/v1"
OLLAMA_DEFAULT_MODEL = "qwen2.5:3b"


class LLMSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    provider: ProviderKind = "ollama"
    base_url: str | None = None
    model: str | None = None
    api_key: SecretStr | None = None
    timeout_sec: float = Field(60.0, gt=0)

    @model_validator(mode="after")
    def _required_for_remote(self) -> LLMSettings:
        if self.provider == "openai_compatible":
            missing = [n for n in ("base_url", "model") if not getattr(self, n)]
            if missing:
                names = ", ".join("LLM_" + m.upper() for m in missing)
                raise ValueError(f"LLM_PROVIDER=openai_compatible이면 필요: {names}")
        return self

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
        if timeout := get("LLM_TIMEOUT_SEC"):
            data["timeout_sec"] = timeout
        return cls.model_validate(data)
