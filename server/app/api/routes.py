"""API 경로 (명세 v0). 판정은 전부 여기서 부르는 코드가 하고, LLM은 대사만 만든다.

architecture.md 6장 표의 8개 경로 + 제안 2개(x-proposal: true):
- GET /events: 시계로 일어나는 일(02:22 입장, NPC 입퇴장, 쪽지)을 서버가 먼저 보내는 SSE
- GET /letters/{version}: 받은 편지 본문 (규칙 10 생성문 포함)
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import AsyncIterator, Iterable
from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Path, Query, Request
from fastapi.responses import StreamingResponse

from app.ai.humanizer import Humanizer
from app.ai.rag import body_at
from app.ai.returning import Returner
from app.ai.written import outside_help
from app.api.limits import client_key, enforce_edge, enforce_rate_limit
from app.api.models import (
    AccuseAction,
    Action,
    ActionResult,
    AdvanceResponse,
    AnomalyView,
    BbsSearchResponse,
    ChangeHandleAction,
    ChoiceRequest,
    ChoiceResponse,
    ChulgeunGreetingView,
    ClueView,
    CommandAction,
    CreateSessionRequest,
    CreateSessionResponse,
    ErrorBody,
    HomepagePage,
    InputTraceAction,
    LetterEditAction,
    LetterView,
    ListLogsAction,
    MediaAction,
    MoveAction,
    OpenLogAction,
    PasswordAction,
    PostSummary,
    PostView,
    ReadPostAction,
    RestoreSessionRequest,
    RuleNoteAction,
    SaveSessionResponse,
    SendMessageRequest,
    SessionState,
    SessionStatePatch,
    SignGuestbookAction,
    SignupAction,
    SseEvent,
    StatePatchEvent,
    StoryClueStep,
    StorySystemMsgStep,
    SystemEvent,
    ViewServerLogsAction,
)
from app.game import GameError, GameSession, guestbook, recall, room_tape, tells, usage
from app.game.anomalies import PLACEHOLDER as NEIGHBORHOOD
from app.game.anomalies import AnomalyScheduler
from app.game.archive import list_logs, open_log
from app.game.chatter import ChatterPlayer
from app.game.director import StoryDirector
from app.game.endings import EndingJudge
from app.game.events import EventRunner
from app.game.homepage import read_page
from app.game.letters import build_letter, edit_letter
from app.game.live import LiveRules
from app.game.memo import memo_view
from app.game.seal import SessionSealer
from app.game.server_logs import view_server_logs
from app.game.session import SENT_MSGS_KEEP, SentMessage
from app.game.tells import TellUnlocker
from app.game.topics import TopicTracker
from app.textnorm import nfkc

BBS_PAGE_SIZE = 10
STREAM_GRACE_SEC = 60.0  # 이벤트 스트림이 끊긴 뒤 이만큼은 밤이 계속 흐른다 (잠깐 끊김)


# 이벤트가 없을 때 보내는 SSE 주석 줄 간격(초). 프록시가 조용한 연결을 끊지 않게 한다.
# 클라이언트는 ':' 줄을 무시한다
HEARTBEAT_SEC = 15.0
HEARTBEAT = ": ping\n\n"
SHOW_INTERVAL = 0.25  # 연출이 도는 동안의 확인 간격 (초)


class SseResponse(StreamingResponse):
    media_type = "text/event-stream"

    def __init__(self, content: AsyncIterator[str]) -> None:
        # 프록시(Render, nginx)가 스트림을 모아 두지 않게 한다
        super().__init__(content, headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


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

# 경로 함수는 모두 async def다. 동기 def는 스레드풀에서 돌아 SSE 스트림(이벤트 루프)과 같은 세션을
# 동시에 바꿀 수 있다. async면 세션 상태는 루프 한 줄에서만 바뀌고 await 사이에서만 끼어든다.
router = APIRouter(
    prefix="/api", responses=COMMON_ERRORS, dependencies=[Depends(enforce_edge), Depends(enforce_rate_limit)]
)

SessionId = Annotated[str, Path(description="세션 id")]
Token = Annotated[str, Header(alias="X-Session-Token", description="세션 생성 때 받은 토큰")]


def _find(request: Request, session_id: str, token: str) -> GameSession:
    try:
        session: GameSession = request.app.state.sessions.get(session_id, token)
    except GameError as e:
        status = 401 if e.code == "invalid_token" else 404
        raise HTTPException(status_code=status, detail=e.code) from e
    session.source = client_key(request)
    return session


TALK_COMMAND = "/말걸기"


def _warm_up(request: Request, s: GameSession) -> None:
    dialogue = getattr(request.app.state, "dialogue", None)
    if dialogue is not None:
        dialogue.warm_up(s)


def _shown(s: GameSession, events: Iterable[SseEvent]) -> list[SseEvent]:
    """내보내기 직전에 대화명을 화면에 찍히는 꼴로 바꾼다 (★). 서버 안에서는 ★ 없는 대화명이 기준이다."""
    out: list[SseEvent] = []
    for e in events:
        handle = getattr(e, "handle", None)
        if handle is not None and (shown := s.shown_handle(handle)) != handle:
            e = e.model_copy(update={"handle": shown})
        out.append(e)
    return out


def _endings(request: Request) -> EndingJudge:
    judge: EndingJudge | None = getattr(request.app.state, "endings", None)
    if judge is None:
        judge = request.app.state.endings = EndingJudge(request.app.state.content)
    return judge


def _live(request: Request) -> LiveRules:
    live: LiveRules | None = getattr(request.app.state, "live", None)
    if live is None:
        st = request.app.state
        runner = getattr(st, "events", None) or EventRunner(st.content)
        live = st.live = LiveRules(st.content, runner, _endings(request))
    return live


def _chatter(request: Request) -> ChatterPlayer:
    c: ChatterPlayer | None = getattr(request.app.state, "chatter", None)
    if c is None:
        st = request.app.state
        c = st.chatter = ChatterPlayer(st.content, st.events, Humanizer().typing_seconds)
    return c


def _returner(request: Request) -> Returner | None:
    st = request.app.state
    dialogue = getattr(st, "dialogue", None)
    if dialogue is None:
        return None
    r: Returner | None = getattr(st, "returner", None)
    if r is None:
        r = st.returner = Returner(st.content, Humanizer(), dialogue.present_npcs, _chatter(request).busy)
    return r


def _topics(request: Request) -> TopicTracker:
    t: TopicTracker | None = getattr(request.app.state, "topics", None)
    if t is None:
        t = request.app.state.topics = TopicTracker(request.app.state.content)
    return t


def _director(request: Request) -> StoryDirector:
    d: StoryDirector | None = getattr(request.app.state, "director", None)
    if d is None:
        d = request.app.state.director = StoryDirector(request.app.state.content)
    return d


def _story_tick(request: Request, s: GameSession) -> list[SseEvent]:
    """디렉터: unlock_when 단서, 막힘 힌트(다음에 그 NPC가 화제를 꺼냄), 막 끝 안전장치."""
    d = _director(request)
    out: list[SseEvent] = [StoryClueStep(event_id="clue_sync", clue_id=c) for c in d.sync_clues(s)]
    decision = d.poll(s)
    if decision is not None:
        content = request.app.state.content
        # 화제를 꺼낼 사람은 지금 방에 있는 LLM NPC. 연결된 NPC가 없으면 방에 있는 다른 사람이 꺼낸다
        present = [
            c.id for c in content.characters.values() if c.handle in s.live.room and c.controlled_by is None
        ]
        npc = decision.npc if decision.npc in present else (present[0] if present else None)
        if npc is not None:
            post = content.bbs.get(decision.post_id) if decision.post_id else None
            topic = f"게시판의 '{post.title}' 글" if post is not None else f"'{decision.topic}'"
            s.pending_hint = (npc, f"{topic} 얘기를 꺼낸다")
    if s.clock.night_over:
        runner = request.app.state.events
        for event_id in d.safety_events(s):
            out += runner.fire(s, event_id)
        # 막의 중간 밤(예: 3막 n3)도 04:00이면 그 밤의 끝 이벤트로 방(VHS) 화면에 넘긴다
        out += runner.night_end(s)
    return out


def _sync_clock(request: Request, s: GameSession) -> None:
    """실제로 흐른 시간만큼 게임 시계를 흘린다. 접속 중에만 흐른다 (밤 끝에서 멈춤).

    이벤트 스트림을 읽는 창이 없으면(탭을 닫았으면) STREAM_GRACE_SEC 뒤부터 밤이 멈춰 기다린다.
    """
    now = time.monotonic()
    last, s.last_wall = s.last_wall, now
    scale: float = request.app.state.clock_scale
    if s.show_sec is None:
        s.show_sec = 0.0
    if s.connected and s.night_started and last is not None and not s.clock.night_over:
        until = now if s.last_stream is None else min(now, s.last_stream + STREAM_GRACE_SEC)
        passed = max(0.0, until - last)
        if s.playbacks:  # 연출이 도는 동안 게임 시계는 멈춘다 (02:22는 다 보고 나서야 02:23이 된다)
            s.show_sec += passed * max(1.0, scale)  # 시계를 빨리 돌리는 테스트에서는 연출도 그만큼 빨리
        else:
            minutes = passed * scale
            if s.clock.is_last_night:  # 다음 밤이 없다. 엔딩을 고를 때까지 밤이 끝나지 않는다
                left = (s.clock.night.end - s.clock.now).total_seconds() / 60 - 1
                minutes = min(minutes, max(0.0, left))
            s.clock.advance(minutes)


def _anomalies(request: Request, s: GameSession) -> AnomalyView:
    sched: AnomalyScheduler | None = getattr(request.app.state, "anomalies", None)
    if sched is None:
        sched = request.app.state.anomalies = AnomalyScheduler(request.app.state.content)
    a = sched.state(s)
    return AnomalyView(
        hgxwch_count=a.hgxwch_count,
        photo_stage=a.photo_stage,  # type: ignore[arg-type]
        # 동네는 받지 않으므로 자리표시자를 지운다 (지어내지 않는다)
        chulgeun_greetings=[
            ChulgeunGreetingView(at=g.at, place=g.place.replace(NEIGHBORHOOD, "").strip())
            for g in a.chulgeun_greetings
        ],
    )


def _state(request: Request, s: GameSession) -> SessionState:
    state = s.to_state()
    state.anomalies = _anomalies(request, s)
    dialogue = getattr(request.app.state, "dialogue", None)
    if dialogue is not None:
        state.line = s.line_sent = dialogue.line_view(s)
    content = request.app.state.content
    state.memo = s.memo_sent = memo_view(content, s)
    clues = {c.id: c for a in content.acts.values() for c in a.clues}
    clues |= {c.id: c for c in content.common.reaction_clues}  # 규칙을 어겼을 때의 반응 단서
    tell = {t.id: t for t in content.common.tell_clues}
    state.clues = [
        ClueView(id=i, name=clues[i].name, description=clues[i].description)
        if i in clues
        else ClueView(id=i, name=tell[i].name, description=tell[i].description)
        if i in tell
        else ClueView(id=i, name=i, description="")
        for i in sorted(s.clues)
    ]
    return state


def _memo_patch(request: Request, s: GameSession) -> list[StatePatchEvent]:
    """할 일 종이가 바뀌었으면 알린다. 처음 받은 상태 뒤로 달라진 것만."""
    view = memo_view(request.app.state.content, s)
    if view == (s.memo_sent or []):
        return []
    s.memo_sent = view
    return [StatePatchEvent(patch=SessionStatePatch(memo=view))]


def _line_patch(request: Request, s: GameSession) -> list[StatePatchEvent]:
    """전화선 상태(도수, NO CARRIER)가 바뀌었으면 알린다."""
    dialogue = getattr(request.app.state, "dialogue", None)
    view = dialogue.line_view(s) if dialogue is not None else None
    if view is None or view == s.line_sent:
        return []
    s.line_sent = view
    return [StatePatchEvent(patch=SessionStatePatch(line=view))]


def _tell_events(request: Request, s: GameSession) -> list[StoryClueStep]:
    """본 것·노트·질문이 바뀐 뒤 새로 풀린 버릇 단서."""
    unlocker: TellUnlocker | None = getattr(request.app.state, "tells", None)
    if unlocker is None:
        unlocker = request.app.state.tells = TellUnlocker(request.app.state.content)
    return [StoryClueStep(event_id="tell_unlock", clue_id=c) for c in unlocker.sync(s)]


def _check_handle(request: Request, handle: str) -> None:
    """빈 대화명과 이미 있는 사람(등장인물)의 대화명은 쓸 수 없다. 공백·대소문자는 무시하고 비교한다."""
    key = _handle_key(handle)
    if not key:
        raise GameError("handle_blank")
    if any(_handle_key(c.handle) == key for c in request.app.state.content.characters.values()):
        raise GameError("handle_taken")


_ZERO_WIDTH = dict.fromkeys(map(ord, "\u200b\u200c\u200d\u2060\ufeff"))


def _canonical_to(request: Request, to: str) -> str:
    """귓속말 대상: 등장인물 대화명과 전각·공백·대소문자만 다르면 그 대화명으로."""
    key = _handle_key(to)
    handles = (c.handle for c in request.app.state.content.characters.values())
    return next((h for h in handles if _handle_key(h) == key), to.strip())


def _is_online(request: Request, s: GameSession, handle: str) -> bool:
    """귓속말을 받을 수 있나: 대화방에 있거나(스크립트 입장 포함), 일정상 접속해 있거나, 플레이어 자신."""
    here = {c.handle for c in request.app.state.dialogue.present_npcs(s, lurkers=True)}
    return handle in here | s.live.room or _handle_key(handle) == _handle_key(s.handle or "")


def _handle_key(handle: str) -> str:
    """대화명 비교용: 전각·공백·대소문자와 ★을 무시한다 (★은 이름이 아니라 붙였다 뗐다 하는 표시다)."""
    return "".join(nfkc(handle).translate(_ZERO_WIDTH).replace("★", "").split()).casefold()


def _end_night_if_over(s: GameSession) -> list[StatePatchEvent]:
    # 마지막 밤은 시간으로 끝나지 않는다. 엔딩을 골라야 끝난다
    if s.connected and s.clock.night_over and not s.clock.is_last_night:
        s.connected = False
        return [StatePatchEvent(patch=SessionStatePatch(connected=False, game_clock=s.clock.iso()))]
    return []


def _clock_patch(s: GameSession, sent: list[str]) -> list[StatePatchEvent]:
    """게임 시각의 분이 바뀌면 알린다 (상태 막대 시계). sent는 마지막으로 알린 분."""
    minute = s.clock.iso()[:16]
    if not s.connected or minute == sent[0]:
        return []
    sent[0] = minute
    patch = SessionStatePatch(game_clock=s.clock.iso(), countdown_seconds=s.clock.countdown_seconds())
    return [StatePatchEvent(patch=patch)]


@router.post("/sessions", response_model=CreateSessionResponse, status_code=201, tags=["session"])
async def create_session(request: Request, body: CreateSessionRequest) -> CreateSessionResponse:
    """새 게임 시작."""
    try:
        s = request.app.state.sessions.create(body.difficulty, body.record_input)
    except GameError as e:  # 세션이 가득 찼다 (쓰고 있는 세션은 지우지 않는다)
        raise HTTPException(status_code=429, detail=e.code, headers={"Retry-After": "600"}) from e
    return CreateSessionResponse(session_id=s.session_id, token=s.token, state=_state(request, s))


def _sealer(request: Request) -> SessionSealer | None:
    st = request.app.state
    if not hasattr(st, "sealer"):
        st.sealer = SessionSealer.from_env()
    return st.sealer  # type: ignore[no-any-return]


@router.post(
    "/sessions/{session_id}/save",
    response_model=SaveSessionResponse,
    tags=["session"],
    openapi_extra={"x-proposal": True},
)
async def save_session(request: Request, session_id: SessionId, token: Token) -> SaveSessionResponse:
    """진행 상황을 암호화해 돌려준다. 서버가 쉬었다 깨어나도 이어 갈 수 있게 브라우저가 맡아 둔다."""
    s = _find(request, session_id, token)
    sealer = _sealer(request)
    return SaveSessionResponse(blob=sealer.seal(s) if sealer is not None else None)


@router.post(
    "/sessions/restore",
    response_model=CreateSessionResponse,
    responses={422: {"model": ErrorBody, "description": "save_invalid: 열 수 없거나 오래된 덩어리"}},
    tags=["session"],
    openapi_extra={"x-proposal": True},
)
async def restore_session(request: Request, body: RestoreSessionRequest) -> CreateSessionResponse:
    """맡아 둔 덩어리로 같은 판을 이어 간다. 세션 id와 토큰은 그대로다."""
    sealer = _sealer(request)
    store = request.app.state.sessions
    s = sealer.unseal(body.blob, store.new_clock) if sealer is not None else None
    if s is None:
        raise HTTPException(status_code=422, detail="save_invalid")
    try:
        s = store.adopt(s)
    except GameError as e:
        raise HTTPException(status_code=429, detail=e.code, headers={"Retry-After": "600"}) from e
    s.source = client_key(request)
    return CreateSessionResponse(session_id=s.session_id, token=s.token, state=_state(request, s))


@router.get("/sessions/{session_id}/state", response_model=SessionState, tags=["session"])
async def get_state(request: Request, session_id: SessionId, token: Token) -> SessionState:
    """현재 상태 (클라이언트에 보여도 되는 것만)."""
    s = _find(request, session_id, token)
    _sync_clock(request, s)
    return _state(request, s)


@router.post(
    "/sessions/{session_id}/messages",
    status_code=200,
    responses=SSE_RESPONSE,
    response_class=SseResponse,
    tags=["chat"],
)
async def send_message(
    request: Request, session_id: SessionId, token: Token, body: SendMessageRequest
) -> SseResponse:
    """대화방/귓속말/오프라인 메시지 전송. 응답은 이 메시지에 대한 반응 SSE 스트림."""
    session = _find(request, session_id, token)
    _sync_clock(request, session)  # 시각이 걸린 규칙(02:22 등)은 지금 시각으로 판정한다
    # 4막 PC방(오프라인 장면)에서는 같은 자리 사람들에게 오프라인 채널로 말한다
    offline_ok = body.channel == "offline" and session.screen == "offline" and session.scene == "sc_pcbang"
    if not session.connected or (session.screen not in ("chat_room", "club") and not offline_ok):
        raise HTTPException(status_code=409, detail="not_in_chat")
    if body.channel == "whisper" and not body.to:
        raise HTTPException(status_code=422, detail="whisper_requires_to")
    if body.to:  # '/귓 ００００'도 그 사람에게 간다
        body = body.model_copy(update={"to": _canonical_to(request, body.to)})
    # 판정·분류는 전각(ＡＩ, ０２：２２)을 보통 글자로 바꾼 말로 한다. 한글은 그대로다
    body = body.model_copy(update={"text": nfkc(body.text)})
    if not body.text.translate(
        _ZERO_WIDTH
    ).strip():  # 공백만 보낸 말은 판정도 대답도 하지 않는다 ('...'은 말이다)
        raise HTTPException(status_code=422, detail="empty_text")
    sent = session.sent_msgs.get(body.client_msg_id)
    if sent is not None:
        # 재전송: 판정은 되풀이하지 않는다. 앞 스트림이 읽혔으면 낸 줄을 다시 보내고,
        # 연결이 먼저 끊겨 안 읽혔으면 대답을 지금 만든다
        if sent.started:
            return SseResponse(_replay(list(sent.lines)))
        return SseResponse(_answer(request, session, body, sent))
    session.messages_sent += 1
    session.last_said = time.monotonic()
    # 규칙 판정이 먼저다 (코드). 위반 반응이 NPC 대답보다 앞에 나간다
    judged = _live(request).on_message(session, body.channel, body.text, body.to)
    # 주제 분류(코드)는 NPC 대답 전에. 이 말로 풀리는 이벤트·단서는 다음 events 폴링과 디렉터가 처리한다
    absent = body.channel == "whisper" and bool(body.to) and not _is_online(request, session, body.to or "")
    if not absent:  # 없는 사람에게 한 귓속말은 물어본 것이 아니다
        _topics(request).hear(session, body.channel, body.to, body.text)
    judged += [*_tell_events(request, session), *_story_tick(request, session), *session.room_patch()]
    if absent and body.to:
        text = f"*** {body.to[:12]} 님은 접속해 있지 않습니다 ***"
        judged.append(StorySystemMsgStep(event_id="whisper_absent", text=text))
    sent = SentMessage(
        judged=[
            f"data: {e.model_dump_json(by_alias=True, exclude_none=True)}\n\n"
            for e in _shown(session, judged)
        ]
    )
    session.sent_msgs[body.client_msg_id] = sent
    while len(session.sent_msgs) > SENT_MSGS_KEEP:
        session.sent_msgs.popitem(last=False)
    return SseResponse(_answer(request, session, body, sent))


async def _answer(
    request: Request, session: GameSession, body: SendMessageRequest, sent: SentMessage
) -> AsyncIterator[str]:
    """판정 줄을 내고 NPC 대답을 스트리밍한다. 낸 줄은 재전송에 대비해 sent에 남긴다."""
    sent.started = True
    for line in sent.judged:
        sent.lines.append(line)
        yield line
    # 정말로 한 말일 수 있다. 대답할 사람이 없거나 접속이 끊긴 때에도 실제 상담 안내는 먼저 띄운다
    if (help_text := outside_help(body.text)) is not None:
        line = f"data: {SystemEvent(text=help_text).model_dump_json()}\n\n"
        sent.lines.append(line)
        yield line
    if session.connected:  # 강제 종료·배드 엔딩이면 아무도 대답하지 않는다
        async for raw in request.app.state.dialogue.reply(session, body.channel, body.to, body.text):
            (event,) = _shown(session, [raw])
            line = f"data: {event.model_dump_json()}\n\n"
            sent.lines.append(line)
            yield line
    for patch in [*_line_patch(request, session), *_memo_patch(request, session)]:
        line = f"data: {patch.model_dump_json(exclude_none=True)}\n\n"
        sent.lines.append(line)
        yield line
    sent.done = True


async def _replay(lines: list[str]) -> AsyncIterator[str]:
    for line in lines:
        yield line


@router.get(
    "/sessions/{session_id}/events",
    status_code=200,
    responses=SSE_RESPONSE,
    response_class=SseResponse,
    tags=["chat"],
    openapi_extra={"x-proposal": True},
)
async def stream_events(request: Request, session_id: SessionId, token: Token) -> SseResponse:
    """[제안] 서버가 먼저 보내는 이벤트 SSE. 접속 중 계속 열어 두고, 밤이 끝나면 닫는다."""
    s = _find(request, session_id, token)
    runner = request.app.state.events
    live = _live(request)
    chatter = _chatter(request)
    returner = _returner(request)
    interval: float = request.app.state.events_interval

    # 재연결하면 새 스트림만 이벤트를 받는다. 끊긴 줄 모르는 옛 스트림이 이벤트를 가져가 잃어버리지 않게
    s.stream_gen += 1
    gen = s.stream_gen
    # 화면이 끊겨 있던 동안은 인사할 수 없었다. 인사 마감(규칙 7)을 그만큼 미룬다
    if s.last_stream is not None:
        gap = max(0.0, time.monotonic() - s.last_stream)
        s.live.greet_due = {h: due + gap for h, due in s.live.greet_due.items()}

    async def stream() -> AsyncIterator[str]:
        last_sent = time.monotonic()
        clock_sent = [s.clock.iso()[:16]]
        if s.connected and (choice := runner.pending_choice(s)):
            yield f"data: {choice.model_dump_json(by_alias=True, exclude_none=True)}\n\n"
        while s.connected and s.ending is None and s.stream_gen == gen:
            _sync_clock(request, s)  # 멈춰 있던 동안은 흘리지 않고, 지금부터 다시 흐른다
            s.last_stream = time.monotonic()
            request.app.state.sessions.touch(s.session_id)  # 스트림을 열어 둔 동안은 쉬는 세션이 아니다
            polled = runner.poll(s)
            ticked = [*polled, *live.tick(s, polled), *_story_tick(request, s), *chatter.tick(s)]
            ticked += _tell_events(request, s)  # 노트에 먼저 적고 말버릇은 나중에 들었을 때
            if returner is not None:
                ticked += returner.tick(s)
            for event in _shown(
                s,
                [
                    *ticked,
                    *_memo_patch(request, s),  # 접속이 끊겼다는 소식이 마지막이다
                    *_end_night_if_over(s),
                    *_clock_patch(s, clock_sent),
                    *_line_patch(request, s),
                ],
            ):
                yield f"data: {event.model_dump_json(by_alias=True, exclude_none=True)}\n\n"
                last_sent = time.monotonic()
            if time.monotonic() - last_sent >= HEARTBEAT_SEC:
                yield HEARTBEAT
                last_sent = time.monotonic()
            if not s.connected or await request.is_disconnected():
                return
            await asyncio.sleep(min(interval, SHOW_INTERVAL) if s.playbacks else interval)

    return SseResponse(stream())


@router.post(
    "/sessions/{session_id}/actions",
    response_model=ActionResult,
    response_model_exclude_none=True,  # state_patch는 SSE처럼 바뀐 필드만 보낸다
    tags=["play"],
)
async def do_action(
    request: Request, session_id: SessionId, token: Token, body: Annotated[Action, Body()]
) -> ActionResult:
    """조사 행동. 판정은 전부 서버. 1막은 signup, move까지 (나머지는 이후 작업)."""
    result = await _do_action(request, session_id, token, body)
    s = _find(request, session_id, token)
    result.events = [*_shown(s, result.events), *_memo_patch(request, s)]
    return result


async def _do_action(request: Request, session_id: SessionId, token: Token, body: Action) -> ActionResult:
    s = _find(request, session_id, token)
    _sync_clock(request, s)
    try:
        if isinstance(body, SignupAction):
            _check_handle(request, body.handle)
            s.signup(body.real_name, body.handle)
            _warm_up(request, s)  # 프롤로그와 모뎀 접속을 보는 동안
            return ActionResult(accepted=True, events=request.app.state.events.open_game(s))
        elif isinstance(body, MoveAction):
            if s.screen == "modem" and body.screen == "main_menu":
                s.connect()
                s.last_wall = time.monotonic()
            else:
                s.move(body.screen)
                if body.screen == "letter" and (letters := s.visible_letters()):
                    tells.see_letter(s, request.app.state.content, letters[-1])
                    return ActionResult(accepted=True, events=_tell_events(request, s))
        elif isinstance(body, ReadPostAction):
            post = request.app.state.bbs.get(body.post_id, s.clock.now)
            if post is None:  # 없거나 아직 올라오지 않은 글
                return ActionResult(accepted=False)
            s.read_posts.add(post.meta.id)
            tells.see_post(s, post.meta.id)
            tell_events = [*_tell_events(request, s), *_story_tick(request, s)]
            m = post.meta
            body_now = usage.fill(s, body_at(post, s.clock.now))
            view = PostView(
                id=m.id, board=m.board, handle=m.handle, date=m.date, title=post.title, body=body_now
            )
            return ActionResult(accepted=True, post=view, events=tell_events)
        elif isinstance(body, PasswordAction):
            ok, events = request.app.state.puzzle.submit(s, body.target, body.value)
            return ActionResult(accepted=ok, events=events)
        elif isinstance(body, RuleNoteAction):
            if not _endings(request).write_note(s, body.entry):
                return ActionResult(accepted=False)
            return ActionResult(accepted=True, events=_tell_events(request, s))
        elif isinstance(body, LetterEditAction):
            view = build_letter(request.app.state.content, s, body.version)
            if view is None or not s.connected or not edit_letter(s, view, body.kind, body.line_no):
                return ActionResult(accepted=False)
            events = _live(request).on_letter_edit(s, body.kind)
            patch = SessionStatePatch(letters=s.visible_letters())
            return ActionResult(accepted=True, events=[StatePatchEvent(patch=patch), *events])
        elif isinstance(body, SignGuestbookAction):
            # 정말로 한 말일 수 있다. 글을 받지 않은 때에도 실제 상담 안내는 띄운다
            help_text = outside_help(body.text)
            notice = [SystemEvent(text=help_text)] if help_text is not None else []
            return ActionResult(
                accepted=guestbook.sign(s, body.text, answered=help_text is None), events=notice
            )
        elif isinstance(body, AccuseAction):
            result = _endings(request).accuse(s, body.rule_no, body.accused_handle)
            reaction = _endings(request).accusation_reaction(s, body.accused_handle, result)
            return ActionResult(accepted=result.verdict == "acknowledged", events=list(reaction))
        elif isinstance(body, MediaAction):
            views = s.counters.get(room_tape.VIEWS, 0)
            events = request.app.state.events.act_on(
                s, "player_action", action=body.action, target=body.target, region=body.region
            )
            if body.action == "play_video" and body.target == "vhs_room":
                room_tape.count_view(s, views)
                events = [*events, room_tape.tape_step(s, events)]
            return ActionResult(accepted=True, events=events)
        elif isinstance(body, CommandAction):
            # "/말걸기 대상"은 그 자리 사람에게 말을 거는 행동 (4막 PC방 카운터: player_talks_to)
            on = "player_talks_to" if body.command == TALK_COMMAND else "player_command"
            events = request.app.state.events.act_on(s, on, command=body.command, target=body.target)
            return ActionResult(accepted=True, events=events)
        elif isinstance(body, ChangeHandleAction):
            if not s.connected:
                raise GameError("not_connected")
            _check_handle(request, body.handle)
            return ActionResult(accepted=True, events=_live(request).on_handle(s, body.handle))
        elif isinstance(body, OpenLogAction):
            log, clue_steps = open_log(request.app.state.content, s, body.log_id)
            if log is None:
                return ActionResult(accepted=False)
            return ActionResult(accepted=True, log=log, events=[*clue_steps, *_tell_events(request, s)])
        elif isinstance(body, ListLogsAction):
            ids = list_logs(request.app.state.content, s)
            return ActionResult(accepted=ids is not None, log_ids=ids)
        elif isinstance(body, ViewServerLogsAction):
            server_log, clue_steps = view_server_logs(request.app.state.content, s, body.month)
            if server_log is None:
                return ActionResult(accepted=False)
            return ActionResult(accepted=True, server_log=server_log, events=list(clue_steps))
        elif isinstance(body, InputTraceAction):
            if body.deleted_text:
                recall.erased_something(s)
            stored = s.traces.record(
                s.night, s.act, body.deleted_text, body.hesitation_ms, body.chars_per_sec
            )
            return ActionResult(accepted=stored)
        else:
            return ActionResult(accepted=False)
    except GameError as e:
        raise HTTPException(status_code=409, detail=e.code) from e
    return ActionResult(accepted=True, events=[*request.app.state.events.poll(s), *s.room_patch()])


@router.get(
    "/sessions/{session_id}/letters/{version}",
    response_model=LetterView,
    tags=["play"],
    openapi_extra={"x-proposal": True},
)
async def get_letter(
    request: Request, session_id: SessionId, token: Token, version: Annotated[str, Path()]
) -> LetterView:
    """[제안] 받은 편지 본문. 받지 않은 버전은 404."""
    s = _find(request, session_id, token)
    view = build_letter(request.app.state.content, s, version)
    if view is None:
        raise HTTPException(status_code=404, detail="letter_not_received")
    return view


@router.get("/sessions/{session_id}/bbs/search", response_model=BbsSearchResponse, tags=["play"])
async def search_bbs(
    request: Request,
    session_id: SessionId,
    token: Token,
    q: Annotated[str, Query(max_length=40, description="비우면 최신 글 목록")] = "",
    board: Annotated[str | None, Query()] = None,
    page: Annotated[int, Query(ge=1)] = 1,
) -> BbsSearchResponse:
    """게시판 검색. 글 본문은 actions read_post로 연다 (읽은 글 추적)."""
    s = _find(request, session_id, token)
    _sync_clock(request, s)
    hits = request.app.state.bbs.search(q, s.clock.now, board=board)
    start = (page - 1) * BBS_PAGE_SIZE
    posts = [
        PostSummary(
            id=h.post.meta.id,
            board=h.post.meta.board,
            handle=h.post.meta.handle,
            date=h.post.meta.date,
            title=h.post.title,
            read=h.post.meta.id in s.read_posts,
        )
        for h in hits[start : start + BBS_PAGE_SIZE]
    ]
    return BbsSearchResponse(query=q, total=len(hits), posts=posts)


@router.get("/sessions/{session_id}/homepage/{page}", response_model=HomepagePage, tags=["play"])
async def get_homepage(
    request: Request, session_id: SessionId, token: Token, page: Annotated[str, Path()]
) -> HomepagePage:
    """홈페이지 페이지. 잠긴 페이지는 403."""
    # 없거나 아직 주소를 모르는(영역이 안 열린) 페이지는 404
    s = _find(request, session_id, token)
    try:
        html = read_page(request.app.state.content, s, page)
    except GameError as e:
        raise HTTPException(status_code=403 if e.code == "locked" else 404, detail=e.code) from e
    return HomepagePage(page=page, html=html)


@router.post("/sessions/{session_id}/advance", response_model=AdvanceResponse, tags=["session"])
async def advance(request: Request, session_id: SessionId, token: Token) -> AdvanceResponse:
    """접속 종료, 다음 밤으로. 마지막 밤이거나 엔딩 뒤에는 409."""
    s = _find(request, session_id, token)
    if s.ending is not None:
        raise HTTPException(status_code=409, detail="game_over")
    _sync_clock(request, s)
    if s.clock.is_last_night:
        # 다음 밤은 없지만, 집에서 접속을 끊으면 그 길로 PC방에 간다 (act4 ev_leave_home)
        going = s.connected and request.app.state.events.intercept_quit(s)
        raise HTTPException(status_code=409, detail="quit_interrupted" if going else "last_night")
    interrupted, monologue = request.app.state.events.quit(s)
    if interrupted:  # 종료가 가로막혔다. 연출은 events 스트림으로 이어진다
        raise HTTPException(status_code=409, detail="quit_interrupted")
    s.clock.set_time(s.clock.night.end)
    _story_tick(request, s)  # 막의 마지막 밤이면 안전장치가 모자란 이벤트를 발동한다
    try:
        s.advance_night()
    except GameError as e:
        raise HTTPException(status_code=409, detail=e.code) from e
    _warm_up(request, s)
    return AdvanceResponse(state=_state(request, s), monologue=monologue)


@router.post("/sessions/{session_id}/choices", response_model=ChoiceResponse, tags=["session"])
async def make_choice(
    request: Request, session_id: SessionId, token: Token, body: ChoiceRequest
) -> ChoiceResponse:
    """막 결정·엔딩 선택. 보이지 않는 선택지를 보내면 409."""
    s = _find(request, session_id, token)
    try:
        ending = _endings(request).choose(s, body.choice, body.recipients, body.reply_text)
    except GameError as e:
        raise HTTPException(status_code=409, detail=e.code) from e
    s.screen = "ending"
    judge = _endings(request)
    return ChoiceResponse(
        ending=ending,
        outside_help=outside_help(body.reply_text) if body.reply_text else None,
        scene=judge.scene(ending, s),
        epilogue=judge.epilogue(ending),
        state=_state(request, s),
    )
