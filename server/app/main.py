"""FastAPI 앱."""

from __future__ import annotations

import asyncio
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import TYPE_CHECKING, Any

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import TypeAdapter
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.limits import BodySizeLimit, RateLimiter
from app.api.models import PLAIN_SSE_EVENTS, ErrorBody, StoryEvent
from app.api.routes import router

if TYPE_CHECKING:
    from app.game import SessionStore

API_VERSION = "0.1.0"
log = logging.getLogger(__name__)


def create_app() -> FastAPI:
    app = FastAPI(title="HGXWCH", version=API_VERSION, lifespan=_lifespan)
    app.include_router(router)
    # 요청 본문 상한 (바이트). 가장 긴 입력(쪽지 400자)도 수 KB면 충분하다.
    # CORS보다 안쪽이라 413에도 CORS 헤더가 붙는다
    app.add_middleware(
        BodySizeLimit,
        max_bytes=int(os.environ.get("MAX_BODY_BYTES", "16384")),
        by_path={"/api/sessions/restore": 600_000},  # 브라우저가 맡아 둔 진행 상황 (seal.MAX_BLOB)
    )

    # 클라이언트(itch.io 정적 업로드)는 다른 출처에서 부른다. 허용 출처는 환경변수로만 연다 (쉼표 구분)
    origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
    if origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            allow_methods=["GET", "POST"],
            allow_headers=["Content-Type", "X-Session-Token"],
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        """오류 응답을 명세의 ErrorBody {code, message} 모양으로 맞춘다."""
        code = exc.detail if isinstance(exc.detail, str) else "http_error"
        return JSONResponse(
            ErrorBody(code=code, message=code).model_dump(),
            status_code=exc.status_code,
            headers=getattr(exc, "headers", None),
        )

    @app.get("/healthz", include_in_schema=False)
    def healthz() -> dict[str, str]:
        return {"status": "ok"}

    # 게임 시계 배속(게임 분/실제 초)과 이벤트 스트림 확인 간격. 테스트가 바꿀 수 있다
    app.state.clock_scale = float(os.environ.get("CLOCK_SCALE", "0.2"))
    app.state.events_interval = 1.0
    # IP별 요청 제한 (architecture 8). 환경변수 값 0이면 그 제한을 끈다
    app.state.limits = RateLimiter.from_env()
    # 앞단(deploy/edge)만 아는 값. 있으면 앞단을 거치지 않은 요청은 받지 않는다
    app.state.edge_secret = os.environ.get("EDGE_SECRET", "").strip() or None
    app.openapi = lambda: build_openapi(app)  # type: ignore[method-assign]
    return app


def build_openapi(app: FastAPI) -> dict[str, Any]:
    """FastAPI 기본 명세 + SSE 이벤트 스키마(SseEvent). 경로가 SSE 응답에서 $ref로 가리킨다."""
    if app.openapi_schema:
        return app.openapi_schema
    from fastapi.openapi.utils import get_openapi

    spec = get_openapi(title=app.title, version=app.version, routes=app.routes)
    schemas = spec.setdefault("components", {}).setdefault("schemas", {})
    ref = "#/components/schemas/{model}"
    story = TypeAdapter(StoryEvent).json_schema(ref_template=ref, mode="serialization")
    for name, schema in story.pop("$defs", {}).items():
        schemas.setdefault(name, schema)
    story["title"] = "StoryEvent"
    schemas["StoryEvent"] = story
    mapping: dict[str, str] = {}
    one_of: list[dict[str, str]] = []
    for m in PLAIN_SSE_EVENTS:
        schemas.setdefault(m.__name__, m.model_json_schema(ref_template=ref, mode="serialization"))
        mapping[m.model_fields["type"].default] = f"#/components/schemas/{m.__name__}"
        one_of.append({"$ref": mapping[m.model_fields["type"].default]})
    mapping["event"] = "#/components/schemas/StoryEvent"
    one_of.append({"$ref": mapping["event"]})
    schemas["SseEvent"] = {"discriminator": {"mapping": mapping, "propertyName": "type"}, "oneOf": one_of}
    if "ActionResult" in schemas:
        schemas["ActionResult"]["properties"]["events"]["items"] = {"$ref": "#/components/schemas/SseEvent"}
    # FastAPI가 스트리밍 응답에 type: string을 덧붙이므로 SSE 응답은 $ref만 남긴다
    for ops in spec.get("paths", {}).values():
        for op in ops.values():
            for resp in op.get("responses", {}).values():
                stream = resp.get("content", {}).get("text/event-stream")
                if stream is not None:
                    stream["schema"] = {"$ref": "#/components/schemas/SseEvent"}
    app.openapi_schema = spec
    return spec


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    if not hasattr(app.state, "dialogue"):  # 테스트는 미리 꽂아 둔다
        _wire_game(app)
    store = getattr(app.state, "sessions", None)
    if store is None or store.file is None:
        yield
        return
    saver = asyncio.create_task(_keep_sessions(store))
    try:
        yield
    finally:
        saver.cancel()
        store.save_all()
        store.file.close()


async def _keep_sessions(store: SessionStore) -> None:
    """몇 초마다 세션을 파일에 옮긴다. 한 번 실패해도 게임은 계속된다."""
    from app.game.persist import SAVE_EVERY_SEC

    while True:
        await asyncio.sleep(SAVE_EVERY_SEC)
        try:
            store.save_all()
        except Exception as err:  # 본문(본명 등)이 섞일 수 있어 종류만 남긴다
            log.warning("세션 저장 실패 (%s)", type(err).__name__)


def _wire_game(app: FastAPI) -> None:
    """콘텐츠, 세션 저장소, NPC 대화를 앱에 연결한다. 콘텐츠가 틀리면 시작 실패 (5.3.2)."""
    from app.ai import BbsIndex, NpcDialogue, RuleValidator
    from app.ai.humanizer import Humanizer
    from app.ai.warm import PromptWarmer
    from app.content import load_content
    from app.game import EventRunner, PuzzleJudge, SessionStore
    from app.game.tells import TellUnlocker
    from app.llm import LLMSettings, create_gateway
    from app.llm.calllog import CallLog
    from app.llm.quota import CallQuota, QuotaLimits

    content = load_content()
    settings = LLMSettings.from_env()
    for warning in settings.deploy_warnings():
        log.warning("설정 확인: %s", warning)
    remote = settings.provider in ("openai_compatible", "none")
    if remote and not app.state.edge_secret and not os.environ.get("CORS_ORIGINS", "").strip():
        log.warning("설정 확인: CORS_ORIGINS와 EDGE_SECRET이 비어 있다 (다른 출처에서 부를 수 없다)")
    if remote and not os.environ.get("SESSION_SEAL_KEY", "").strip():
        log.warning("설정 확인: SESSION_SEAL_KEY가 비어 있다 (서버가 쉬면 진행 상황이 사라진다)")
    call_log = CallLog.from_env()  # DATABASE_URL(sqlite)이 있을 때만 llm_calls·npc_replies 기록
    gateway = create_gateway(settings, call_log=call_log)
    # 로컬 모델은 앞부분을 미리 읽혀 둔다 (LLM_WARMUP=0이면 끈다). 유료 API에는 비용만 들어 켜지 않는다.
    # 시계를 실제보다 빨리 돌리는 건 자동 테스트뿐이라 그때도 켜지 않는다
    warm = (
        settings.provider == "ollama"
        and os.environ.get("LLM_WARMUP", "1") != "0"
        and float(os.environ.get("CLOCK_SCALE", "0.2")) <= 1
    )
    app.state.content = content
    app.state.sessions = SessionStore.from_env(content)
    app.state.events = EventRunner(content)
    app.state.puzzle = PuzzleJudge(content, app.state.events)
    app.state.tells = TellUnlocker(content)
    app.state.bbs = BbsIndex(content.bbs)
    app.state.dialogue = NpcDialogue(
        content,
        gateway,
        RuleValidator(),
        chars_per_sec=8.0,
        humanizer=Humanizer(),
        bbs_index=app.state.bbs,
        outcome_sink=call_log.reply if call_log else None,
        warmer=PromptWarmer(gateway.warm, load=gateway.load) if warm else None,
        # 써 둔 잡담을 먼저 쓴다: 소형 모델은 엉뚱한 답을 하고, 배포에서는 무료 한도를 아낀다
        chat_first=os.environ.get("CHAT_LINES", "1") != "0",
        quota=CallQuota(QuotaLimits.from_env(limited=remote), off=settings.provider == "none"),
        max_retries=int(os.environ.get("LLM_MAX_RETRIES", "").strip() or ("1" if remote else "2")),
    )


app = create_app()
