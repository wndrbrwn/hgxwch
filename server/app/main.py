"""FastAPI 앱."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI
from pydantic import TypeAdapter

from app.api.models import SseEvent
from app.api.routes import router

API_VERSION = "0.1.0"


def create_app() -> FastAPI:
    app = FastAPI(title="HGXWCH", version=API_VERSION)
    app.include_router(router)
    app.openapi = lambda: build_openapi(app)  # type: ignore[method-assign]
    return app


def build_openapi(app: FastAPI) -> dict[str, Any]:
    """FastAPI 기본 명세 + SSE 이벤트 스키마(SseEvent). 경로가 SSE 응답에서 $ref로 가리킨다."""
    if app.openapi_schema:
        return app.openapi_schema
    from fastapi.openapi.utils import get_openapi

    spec = get_openapi(title=app.title, version=app.version, routes=app.routes)
    schemas = spec.setdefault("components", {}).setdefault("schemas", {})
    sse = TypeAdapter(SseEvent).json_schema(ref_template="#/components/schemas/{model}", mode="serialization")
    for name, schema in sse.pop("$defs", {}).items():
        schemas.setdefault(name, schema)
    schemas["SseEvent"] = sse
    # FastAPI가 스트리밍 응답에 type: string을 덧붙이므로 SSE 응답은 $ref만 남긴다
    for ops in spec.get("paths", {}).values():
        for op in ops.values():
            for resp in op.get("responses", {}).values():
                stream = resp.get("content", {}).get("text/event-stream")
                if stream is not None:
                    stream["schema"] = {"$ref": "#/components/schemas/SseEvent"}
    app.openapi_schema = spec
    return spec


app = create_app()
