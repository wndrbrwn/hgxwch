"""API 경로 (명세 v0 초안). 핸들러는 아직 구현하지 않았다 (501).

architecture.md 6장 표의 8개 경로 + 제안 2개(x-proposal: true):
- GET /events: 시계로 일어나는 일(02:22 입장, NPC 입퇴장, 쪽지)을 서버가 먼저 보내는 SSE
- GET /letters/{version}: 받은 편지 본문 (규칙 10 생성문 포함)
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Annotated, Any, NoReturn

from fastapi import APIRouter, Body, Header, HTTPException, Path, Query, Request
from fastapi.responses import StreamingResponse

from app.api.models import (
    Action,
    ActionResult,
    AdvanceResponse,
    BbsSearchResponse,
    ChoiceRequest,
    ChoiceResponse,
    CreateSessionRequest,
    CreateSessionResponse,
    ErrorBody,
    HomepagePage,
    LetterView,
    SendMessageRequest,
    SessionState,
)
from app.game import GameError


class SseResponse(StreamingResponse):
    media_type = "text/event-stream"


SSE_REF = {"$ref": "#/components/schemas/SseEvent"}

SSE_RESPONSE: dict[int | str, dict[str, Any]] = {
    200: {
        "description": "text/event-stream. 각 이벤트의 data는 SseEvent JSON 한 개",
        "content": {"text/event-stream": {"schema": SSE_REF}},
    }
}

COMMON_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorBody, "description": "토큰 없음·불일치"},
    404: {"model": ErrorBody, "description": "세션 없음"},
    429: {"model": ErrorBody, "description": "요청 제한"},
}

router = APIRouter(prefix="/api", responses=COMMON_ERRORS)

SessionId = Annotated[str, Path(description="세션 id")]
Token = Annotated[str, Header(alias="X-Session-Token", description="세션 생성 때 받은 토큰")]


def _not_implemented() -> NoReturn:
    raise HTTPException(status_code=501, detail="not implemented")


@router.post("/sessions", response_model=CreateSessionResponse, status_code=201, tags=["session"])
def create_session(body: CreateSessionRequest) -> CreateSessionResponse:
    """새 게임 시작."""
    _not_implemented()


@router.get("/sessions/{session_id}/state", response_model=SessionState, tags=["session"])
def get_state(session_id: SessionId, token: Token) -> SessionState:
    """현재 상태 (클라이언트에 보여도 되는 것만)."""
    _not_implemented()


@router.post(
    "/sessions/{session_id}/messages",
    status_code=200,
    responses=SSE_RESPONSE,
    response_class=SseResponse,
    tags=["chat"],
)
def send_message(
    request: Request, session_id: SessionId, token: Token, body: SendMessageRequest
) -> SseResponse:
    """대화방/귓속말/오프라인 메시지 전송. 응답은 이 메시지에 대한 반응 SSE 스트림."""
    app_state = request.app.state
    try:
        session = app_state.sessions.get(session_id, token)
    except GameError as e:
        status = 401 if e.code == "invalid_token" else 404
        raise HTTPException(status_code=status, detail=e.code) from e
    if not session.connected or session.screen not in ("chat_room", "club"):
        raise HTTPException(status_code=409, detail="not_in_chat")
    if body.channel == "whisper" and not body.to:
        raise HTTPException(status_code=422, detail="whisper_requires_to")

    async def stream() -> AsyncIterator[str]:
        async for event in app_state.dialogue.reply(session, body.channel, body.to, body.text):
            yield f"data: {event.model_dump_json()}\n\n"

    return SseResponse(stream())


@router.get(
    "/sessions/{session_id}/events",
    status_code=200,
    responses=SSE_RESPONSE,
    response_class=SseResponse,
    tags=["chat"],
    openapi_extra={"x-proposal": True},
)
def stream_events(session_id: SessionId, token: Token) -> None:
    """[제안] 서버가 먼저 보내는 이벤트 SSE. 접속 중 계속 열어 둔다."""
    _not_implemented()


@router.post("/sessions/{session_id}/actions", response_model=ActionResult, tags=["play"])
def do_action(session_id: SessionId, token: Token, body: Annotated[Action, Body()]) -> ActionResult:
    """조사 행동. 판정은 전부 서버."""
    _not_implemented()


@router.get(
    "/sessions/{session_id}/letters/{version}",
    response_model=LetterView,
    tags=["play"],
    openapi_extra={"x-proposal": True},
)
def get_letter(session_id: SessionId, token: Token, version: Annotated[str, Path()]) -> LetterView:
    """[제안] 받은 편지 본문. 받지 않은 버전은 404."""
    _not_implemented()


@router.get("/sessions/{session_id}/bbs/search", response_model=BbsSearchResponse, tags=["play"])
def search_bbs(
    session_id: SessionId,
    token: Token,
    q: Annotated[str, Query(max_length=40, description="비우면 최신 글 목록")] = "",
    board: Annotated[str | None, Query()] = None,
    page: Annotated[int, Query(ge=1)] = 1,
) -> BbsSearchResponse:
    """게시판 검색. 글 본문은 actions read_post로 연다 (읽은 글 추적)."""
    _not_implemented()


@router.get("/sessions/{session_id}/homepage/{page}", response_model=HomepagePage, tags=["play"])
def get_homepage(session_id: SessionId, token: Token, page: Annotated[str, Path()]) -> HomepagePage:
    """홈페이지 페이지. 잠긴 페이지는 403."""
    _not_implemented()


@router.post("/sessions/{session_id}/advance", response_model=AdvanceResponse, tags=["session"])
def advance(session_id: SessionId, token: Token) -> AdvanceResponse:
    """접속 종료, 다음 밤으로."""
    _not_implemented()


@router.post("/sessions/{session_id}/choices", response_model=ChoiceResponse, tags=["session"])
def make_choice(session_id: SessionId, token: Token, body: ChoiceRequest) -> ChoiceResponse:
    """막 결정·엔딩 선택. 보이지 않는 선택지를 보내면 409."""
    _not_implemented()
