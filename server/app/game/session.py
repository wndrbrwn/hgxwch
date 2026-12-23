"""세션과 화면 상태 머신. 상태 변경은 전부 이 모듈의 코드 조건으로만 일어난다."""

from __future__ import annotations

import os
import secrets
import time
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import TYPE_CHECKING, Any

from app.api.models import (
    Difficulty,
    LineView,
    MemoItem,
    RoomView,
    RuleNoteEntry,
    Screen,
    SessionState,
    SessionStatePatch,
    StatePatchEvent,
)
from app.content import ContentBundle
from app.game.clock import GameClock, NightSpan, parse_minute
from app.game.guestbook import GuestEntry
from app.game.memory import NpcMemory
from app.game.recall import Awaited, Told, Waited
from app.game.tally import Tally
from app.game.traces import PlayerTraces
from app.game.typo import Typo

if TYPE_CHECKING:
    from app.game.chatter import ChatterState
    from app.game.persist import SessionFile
    from app.game.rules import RuleState


class GameError(Exception):
    """허용되지 않는 행동. code는 API 오류 코드로 쓴다."""

    def __init__(self, code: str, message: str = "") -> None:
        super().__init__(message or code)
        self.code = code


# 접속 중 자유롭게 오가는 화면. 해금 조건은 이후 단계에서 얹는다.
_ONLINE: frozenset[Screen] = frozenset(
    {"main_menu", "club", "chat_room", "bbs", "archive", "homepage", "letter", "rule_note", "room_vhs"}
)
ROOM_ID = "room3"  # 대화방 3번 '새벽 수다방' (content/facts/truth.yaml)
# 서버 이벤트만 들어갈 수 있는 화면
_SERVER_ONLY: frozenset[Screen] = frozenset({"offline", "ending"})
# 대화방은 동호회에서만 들어간다. 편지함·규칙 노트는 대화방 위에 잠깐 여는 화면이라 바로 돌아온다
# 먼저 열려 있어야 하는 영역 (주소를 알기 전에는 갈 수 없다). act2 ev_homepage_hint가 연다
_AREA: dict[Screen, str] = {"homepage": "homepage_galaxy"}

_ENTRY: dict[Screen, frozenset[Screen]] = {
    "chat_room": frozenset({"club", "chat_room", "letter", "rule_note"}),
}


def build_clock(content: ContentBundle) -> GameClock:
    spans: list[NightSpan] = []
    for act in content.acts.values():
        act_no = int(act.id.removeprefix("act"))
        for n in act.all_nights:
            spans.append(NightSpan(n.id, act_no, parse_minute(n.start), parse_minute(n.end)))
    return GameClock(spans)


@dataclass
class OwedReply:
    """자리를 비운 사이에 받아 아직 대답하지 못한 물음."""

    night: str
    channel: str
    to: str | None
    text: str
    due: float | None = None  # 돌아왔다고 말한 뒤 대답을 보낼 실제 시각 (monotonic)


@dataclass
class HumanState:
    """사람다움 레이어의 세션 상태. 무시 연속 횟수, 자리 비움, 글자 비율 집계."""

    ignored_streak: int = 0
    away_until: dict[str, datetime] = field(default_factory=dict)
    owed: dict[str, OwedReply] = field(default_factory=dict)  # NPC id → 돌아와서 대답할 물음
    greeted_night: str | None = None  # 대화방에서 첫마디에 대답을 받은 밤
    human_chars: int = 0  # 사람이 쓴 글자 (스크립트 대사, 메타 반응 템플릿)
    llm_chars: int = 0  # 생성된 글자

    def is_away(self, npc_id: str, now: datetime) -> bool:
        until = self.away_until.get(npc_id)
        return until is not None and now < until

    @property
    def human_ratio(self) -> float:
        total = self.human_chars + self.llm_chars
        return self.human_chars / total if total else 1.0


@dataclass
class LiveState:
    """대화방에 누가 있는지 (규칙 3·7 판정용). 밤마다 새로."""

    scheduled: set[str] = field(default_factory=set)  # presence 일정으로 들어온 대화명
    room: set[str] = field(default_factory=set)  # 지금 대화방에 있는 대화명 (스크립트 입장 포함)
    greet_due: dict[str, float] = field(default_factory=dict)  # 대화명 → 인사 마감 (실제 시각, monotonic)
    entity_since: float | None = None  # 02:22의 아이디가 들어온 실제 시각. 첫마디를 하면 지운다
    entity_erased: bool = False  # 그동안 쳤다가 지웠다
    room_sent: RoomView | None = None  # 마지막으로 state_patch로 보낸 대화방 인원 (바뀔 때만 다시 보낸다)


@dataclass
class SentMessage:
    """받은 메시지 하나의 응답 스트림 기록 (재전송 처리용). 본문은 SSE data 줄 그대로."""

    judged: list[str]  # 규칙 판정 등 코드가 먼저 낸 줄 (재전송 때 다시 판정하지 않는다)
    lines: list[str] = field(default_factory=list)  # 지금까지 스트림으로 낸 줄
    started: bool = False  # 스트림을 읽기 시작했나 (안 읽혔으면 재전송 때 대답을 그때 만든다)
    done: bool = False


SENT_MSGS_KEEP = 64
CHAT_LOG_KEEP = 2000  # 대화 기록 상한. 넘치면 오래된 줄부터 버린다 (말투 흉내는 최근 줄로 충분)


@dataclass(frozen=True)
class ChatLine:
    """대화방·귓속말 한 줄. speaker는 대화명."""

    speaker: str
    text: str
    channel: str = "room"
    to: str | None = None

    def heard_by(self, handle: str) -> bool:
        """이 사람이 볼 수 있었던 줄인가. 귓속말은 보낸 사람과 받은 사람만 안다."""
        return self.channel != "whisper" or handle in (self.speaker, self.to)


@dataclass
class GameSession:
    session_id: str
    token: str
    difficulty: Difficulty
    record_input: bool
    clock: GameClock
    screen: Screen = "member_check"
    connected: bool = False
    handle: str | None = None
    real_name: str | None = None  # 서버 전용. 상태 응답에 넣지 않는다
    scene: str | None = None
    ending: str | None = None
    letters: list[str] = field(default_factory=list)
    # 규칙 id → 흔적으로 만든 편지 줄 (처음 펼칠 때 굳힘)
    letter_lines: dict[str, str] = field(default_factory=dict)
    # 지운 편지: 버전 → 다시 도착하는 게임 시각. 규칙은 지운 동안에도 그대로 걸려 있다
    letters_gone: dict[str, datetime] = field(default_factory=dict)
    letter_struck: set[tuple[str, int]] = field(default_factory=set)  # 플레이어가 지운 줄 (버전, 번호)
    letters_sent: int = 0  # 지금까지 보낸 편지 수 (엔딩 A는 7통)
    live: LiveState = field(default_factory=LiveState)
    rule_state: RuleState = field(default_factory=lambda: _new_rule_state())  # 위반 기록 (배드 엔딩 판정)
    ending_record: dict[str, str] = field(default_factory=dict)  # 엔딩 D 답장 등 서버 전용 기록
    # NPC 대화가 읽는 상태. 바꾸는 쪽은 코드 조건뿐이다 (LLM 출력은 여기를 바꾸지 못한다)
    flags: set[str] = field(default_factory=set)
    clues: set[str] = field(default_factory=set)
    npc_trust: dict[str, int] = field(default_factory=dict)
    npc_memory: dict[str, NpcMemory] = field(default_factory=dict)  # NPC id → 장기 기억 (밤이 바뀌어도 유지)
    chat_log: list[ChatLine] = field(default_factory=list)
    events_done: set[str] = field(default_factory=set)
    events_running: set[str] = field(default_factory=set)  # 연출 중인 이벤트 (끝나면 events_done)
    playbacks: list[Any] = field(default_factory=list)  # 진행 중인 연출 (EventRunner가 관리)
    # 스트림 밖(접속 종료)에서 시작한 연출의 첫 단계. 다음 이벤트 폴링이 먼저 내보낸다
    outbox: list[Any] = field(default_factory=list)
    night_started: bool = False  # 이 밤의 대화방에 처음 앉은 뒤부터 밤 시계가 흐른다
    stream_gen: int = 0  # 이벤트 스트림 세대. 새로 열면 늘고, 옛 스트림은 다음 바퀴에 닫는다
    read_posts: set[str] = field(default_factory=set)  # 열어 본 게시글 id
    seen: set[str] = field(default_factory=set)  # 본 것 토큰 (letter:r3, post:id, log:id, chat:id)
    rule_notes: dict[int, RuleNoteEntry] = field(default_factory=dict)  # 규칙 번호 → 플레이어가 적은 노트
    topics_asked: set[tuple[str, str]] = field(default_factory=set)  # (npc id, topic)
    scheduled_222: list[str] = field(default_factory=list)  # 다음 02:22에 나올 반응 이벤트
    confession_items: set[str] = field(default_factory=set)  # 은하수에게 털어놓은 갈래 (4막)
    areas: set[str] = field(default_factory=set)  # 열린 영역 (홈페이지, 비밀 게시판 등)
    wrong_passwords: dict[str, int] = field(default_factory=dict)  # 대상별 틀린 횟수
    messages_sent: int = 0
    calls_by_act: dict[int, int] = field(default_factory=dict)  # 막 → 대사를 만들려고 부른 횟수 (재시도 포함)
    source: str | None = None  # 요청을 보낸 곳 (하루 상한용). 어디에도 저장하지 않는다
    memo_sent: list[MemoItem] | None = None  # 화면에 마지막으로 알린 할 일 종이
    line_sent: LineView | None = None  # 화면에 마지막으로 알린 전화선 상태
    # 최근에 받은 메시지 (client_msg_id → 낸 이벤트).
    # 같은 메시지가 다시 오면(재전송) 판정·대답을 되풀이하지 않는다
    sent_msgs: OrderedDict[str, SentMessage] = field(default_factory=OrderedDict)
    # NPC 메시지 앞 날짜 표시 (set_npc_mode timestamp, 예: 새벽세시 → "97/12/21"). 밤이 바뀌어도 남는다
    npc_stamps: dict[str, str] = field(default_factory=dict)
    # 콘텐츠 set_counter·counter_gte (예: room_video_views)
    counters: dict[str, int] = field(default_factory=dict)
    human: HumanState = field(default_factory=HumanState)
    traces: PlayerTraces = field(default_factory=PlayerTraces)  # 지운 문장·타자 습관. 세션과 함께 사라진다
    # 스토리 디렉터: 막힘 타이머(마지막 진전 시각), 단서별 힌트 단계, 선택 근거 로그
    hint_anchor: datetime | None = None
    hint_levels: dict[str, int] = field(default_factory=dict)
    pending_hint: tuple[str, str] | None = None  # (NPC id, 먼저 꺼낼 화제). 그 NPC가 한 번 말하면 지운다
    director_log: list[Any] = field(default_factory=list)
    chatter: ChatterState = field(default_factory=lambda: _new_chatter())  # 회원들끼리의 수다 진행
    told: dict[str, Told] = field(default_factory=dict)  # 흘린 얘기 주제 → 누가 들었나 (원문은 없다)
    recalled: dict[str, str] = field(default_factory=dict)  # 회원이 다시 꺼낸 얘기 → 꺼낸 밤
    waited: dict[str, Waited] = field(default_factory=dict)  # 밤 → 02:22에 망설인 시간
    typo: Typo | None = None  # 대화방에서 방금 낸 오타
    typo_nights: set[str] = field(default_factory=set)  # 회원이 오타를 두고 말한 밤
    guestbook: list[GuestEntry] = field(default_factory=list)  # 은하수 홈페이지 방명록에 남긴 글
    tally: Tally | None = None  # 지운 말이 몇 줄인지 물어본 뒤
    awaited: Awaited | None = None  # 안부를 묻고 대답을 기다리는 사람
    last_said: float | None = None  # 플레이어가 마지막으로 말한 실제 시각 (monotonic). 수다가 잠깐 멈춘다
    show_sec: float | None = (
        None  # 연출 시계 (실제 초). 서버가 돌 때만 흐르고, 없으면 연출도 게임 시계로 센다
    )
    last_stream: float | None = None  # 이벤트 스트림이 마지막으로 돈 실제 시각 (탭을 닫으면 멈춘다)
    last_wall: float | None = None  # 마지막으로 시계를 흘린 실제 시각 (monotonic 초)

    # ------------------------------------------------------------------ 읽기

    @property
    def act(self) -> int:
        return self.clock.night.act

    @property
    def night(self) -> str:
        return self.clock.night.id

    @property
    def notes_named(self) -> int:
        """규칙 노트에 쓴 사람을 적은 규칙 수 ('아무도 아님'도 적은 것이다)."""
        return sum(n.author_guess is not None for n in self.rule_notes.values())

    @property
    def place(self) -> tuple[str, str | None, bool, bool]:
        """지금 앉아 있는 자리. 대답을 만드는 사이에 바뀌었으면 그 대답은 버린다."""
        return (self.night, self.scene, self.connected, self.ending is not None)

    def to_state(self) -> SessionState:
        return SessionState(
            session_id=self.session_id,
            act=self.act,
            night=self.night,
            scene=self.scene,
            game_clock=self.clock.iso(),
            countdown_seconds=self.clock.countdown_seconds(),
            difficulty=self.difficulty,
            handle=self.handle,
            screen=self.screen,
            connected=self.connected,
            letters=self.visible_letters(),
            rule_notes=[self.rule_notes[no] for no in sorted(self.rule_notes)],
            unlocked_areas=sorted(self.areas),
            ending=self.ending,
            room=self.room_view(),
        )

    def visible_letters(self) -> list[str]:
        """편지함에 보이는 편지 (지운 것은 다시 도착할 때까지 빠진다)."""
        return [v for v in self.letters if v not in self.letters_gone]

    def shown_handle(self, handle: str) -> str:
        """화면에 찍히는 대화명. ★을 붙인 회원은 ★까지 (PC방에서 직접 만난 자리에서는 이름만)."""
        if self.scene != "sc_pcbang" and handle in self.rule_state.starred:
            return f"{handle}★"
        return handle

    def room_view(self) -> RoomView | None:
        """대화방 3번 인원. 대화방 화면에 있을 때만. 규칙 11 상태에선 표시가 목록보다 한 명 많다."""
        if not self.connected or self.screen != "chat_room":
            return None
        others = [self.shown_handle(h) for h in sorted(self.live.room - {self.handle})]
        members = [self.handle, *others] if self.handle else others
        extra = 1 if self.rule_state.phantom_active else 0
        return RoomView(room_id=ROOM_ID, members=members, displayed_count=len(members) + extra)

    def room_patch(self) -> list[StatePatchEvent]:
        """인원이 바뀌었으면 state_patch {room}. 대화방 밖이면 보내지 않는다 (화면 전환으로 비운다)."""
        view = self.room_view()
        if view == self.live.room_sent:
            return []
        self.live.room_sent = view
        return [StatePatchEvent(patch=SessionStatePatch(room=view))] if view is not None else []

    # ------------------------------------------------------------------ 전이

    def signup(self, real_name: str, handle: str) -> None:
        """1막 회원정보 재확인. member_check 화면에서 한 번만."""
        if self.screen != "member_check":
            raise GameError("invalid_screen", "회원정보 재확인 단계가 아님")
        self.real_name = real_name
        self.handle = handle
        self.screen = "modem"

    def rename(self, handle: str) -> None:
        """대화명을 바꾼다. 지난 기록의 이름도 바꿔서, ★을 붙인 뒤에도 전에 한 말이 플레이어의 말로 남는다."""
        old, self.handle = self.handle, handle
        if old is None or old == handle:
            return
        self.chat_log[:] = [
            replace(c, speaker=handle if c.speaker == old else c.speaker, to=handle if c.to == old else c.to)
            if old in (c.speaker, c.to)
            else c
            for c in self.chat_log
        ]

    def connect(self) -> None:
        """모뎀 접속 완료 → 메인 메뉴."""
        if self.screen != "modem":
            raise GameError("invalid_screen", "모뎀 화면이 아님")
        self.connected = True
        self.screen = "main_menu"

    def move(self, target: Screen) -> None:
        if self.ending is not None:
            raise GameError("game_over")
        if not self.connected:
            raise GameError("not_connected")
        if target in _SERVER_ONLY:
            raise GameError("forbidden_screen", f"{target}는 서버만 전환한다")
        if target not in _ONLINE:
            raise GameError("invalid_screen")
        need = _AREA.get(target)
        if need is not None and need not in self.areas:
            raise GameError("area_locked", f"{target}는 {need}가 열려야 갈 수 있음")
        allowed_from = _ENTRY.get(target)
        if allowed_from is not None and self.screen not in allowed_from:
            raise GameError("invalid_screen", f"{self.screen}에서 {target}로 갈 수 없음")
        self.screen = target
        if target != "chat_room":
            self.live.room_sent = None  # 돌아오면 인원을 다시 보낸다
        if target == "chat_room":
            self.night_started = True

    def tick(self, minutes: float) -> bool:
        """시간을 흘린다. 밤이 끝나면 접속을 끊고 True."""
        if not self.connected:
            return False
        self.clock.advance(minutes)
        if self.clock.night_over:
            self.connected = False
            return True
        return False

    def memory_of(self, npc_id: str) -> NpcMemory:
        return self.npc_memory.setdefault(npc_id, NpcMemory())

    def trust_of(self, npc_id: str, initial: int | None) -> int:
        return self.npc_trust.get(npc_id, initial or 0)

    def start_countdown(self) -> None:
        """편지 수신(00:00) 이벤트가 부른다. 이미 시작했으면 변화 없음."""
        self.clock.start_countdown()

    def advance_night(self) -> None:
        """접속 종료, 다음 밤으로. 일찍 끊어도 밤을 끝낸 것으로 보고 시계를 밤 끝으로 보낸다."""
        if self.ending is not None:
            raise GameError("game_over")
        if self.clock.is_last_night:
            raise GameError("last_night")
        self.clock.set_time(self.clock.night.end)
        for npc_id, mem in self.npc_memory.items():
            mem.close_night(self.night, self.npc_trust.get(npc_id, 0))
        self.connected = False
        self.clock.next_night()
        self.scene = None
        self.night_started = False
        self.last_stream = None
        self.hint_anchor = None  # 밤 사이 낮 시간을 막힌 시간으로 세지 않는다
        self.playbacks.clear()
        self.outbox.clear()
        self.events_running.clear()
        self.live = LiveState()
        self.awaited = None
        self.rule_state.start_night()
        self.screen = "modem"


class SessionStore:
    """메모리 세션 저장소. 토큰으로만 접근한다."""

    def __init__(
        self,
        content: ContentBundle,
        clock_factory: Callable[[], GameClock] | None = None,
        *,
        max_sessions: int = 0,
        idle_ttl_sec: float = 0.0,
        pressure_idle_sec: float = 1800.0,
        now: Callable[[], float] = time.monotonic,
        file: SessionFile | None = None,
    ) -> None:
        """max_sessions·idle_ttl_sec가 0이면 제한 없음 (테스트 기본값)."""
        self._clock_factory = clock_factory or (lambda: build_clock(content))
        # 마지막으로 쓴 순서대로 (앞이 가장 오래 안 쓴 세션)
        self._sessions: OrderedDict[str, GameSession] = OrderedDict()
        self._last_seen: dict[str, float] = {}
        self.max_sessions = max_sessions
        self.idle_ttl_sec = idle_ttl_sec
        self.pressure_idle_sec = pressure_idle_sec  # 가득 찼을 때 이만큼 안 쓴 세션은 버려도 된다
        self._now = now
        self.file = file  # 서버를 다시 켜도 이어 가게 남기는 곳 (persist.py). 없으면 메모리에만

    @classmethod
    def from_env(cls, content: ContentBundle) -> SessionStore:
        """공개 서버용. 세션 수와 유휴 시간을 묶어 둔다. SESSION_PERSIST=1이면 파일에도 남긴다."""
        from app.game.persist import SessionFile  # persist가 session을 다시 불러오므로 늦게 가져온다

        return cls(
            content,
            file=SessionFile.from_env(),
            max_sessions=int(os.environ.get("SESSION_MAX", "500")),
            idle_ttl_sec=float(os.environ.get("SESSION_IDLE_HOURS", "24")) * 3600,
            pressure_idle_sec=float(os.environ.get("SESSION_PRESSURE_IDLE_MIN", "30")) * 60,
        )

    def __len__(self) -> int:
        return len(self._sessions)

    def _touch(self, sid: str) -> None:
        self._sessions.move_to_end(sid)
        self._last_seen[sid] = self._now()

    def _drop(self, sid: str) -> None:
        self._sessions.pop(sid, None)
        self._last_seen.pop(sid, None)

    def touch(self, session_id: str) -> None:
        """열려 있는 이벤트 스트림처럼 요청 없이 쓰고 있는 세션을 '사용 중'으로 표시한다."""
        if session_id in self._sessions:
            self._touch(session_id)

    def _evict(self) -> None:
        """유휴 시간이 지난 세션을 버린다. 그래도 가득하면 한동안 안 쓴 세션만 오래된 것부터 버리고,
        그래도 자리가 없으면 새 세션을 받지 않는다 (쓰고 있는 세션은 지우지 않는다)."""
        now = self._now()
        if self.idle_ttl_sec > 0:
            self._drop_idle_since(now - self.idle_ttl_sec)
        if self.max_sessions > 0 and len(self._sessions) >= self.max_sessions:
            self._drop_idle_since(now - self.pressure_idle_sec, keep=self.max_sessions - 1)
            if len(self._sessions) >= self.max_sessions:
                raise GameError("server_full")

    def _drop_idle_since(self, cutoff: float, keep: int = 0) -> None:
        """cutoff 전부터 안 쓴 세션을 오래된 것부터 버린다. keep 개수까지 줄면 멈춘다."""
        while len(self._sessions) > keep:
            sid = next(iter(self._sessions))
            if self._last_seen[sid] > cutoff:
                break
            self._drop(sid)

    def create(self, difficulty: Difficulty = "normal", record_input: bool = True) -> GameSession:
        sid = secrets.token_urlsafe(9)
        s = GameSession(
            session_id=sid,
            token=secrets.token_urlsafe(24),
            difficulty=difficulty,
            record_input=record_input,
            clock=self._clock_factory(),
            traces=PlayerTraces(enabled=record_input),
        )
        self._evict()
        self._sessions[sid] = s
        self._touch(sid)
        return s

    def get(self, session_id: str, token: str) -> GameSession:
        s = self._sessions.get(session_id)
        if s is None and self.file is not None:
            s = self.file.load(session_id, self._clock_factory, self.idle_ttl_sec)
            if s is not None and secrets.compare_digest(s.token.encode(), token.encode()):
                self._evict()
                self._sessions[session_id] = s
                self._touch(session_id)
        if s is None:
            raise GameError("session_not_found")
        if not secrets.compare_digest(s.token.encode(), token.encode()):  # 비ASCII 토큰도 500 없이 거절
            raise GameError("invalid_token")
        if self.idle_ttl_sec > 0 and self._now() - self._last_seen[session_id] > self.idle_ttl_sec:
            self._drop(session_id)
            raise GameError("session_not_found")
        self._touch(session_id)
        return s

    def adopt(self, s: GameSession) -> GameSession:
        """브라우저가 맡아 둔 판을 다시 앉힌다. 서버에 아직 살아 있으면 그쪽이 더 새것이다."""
        live = self._sessions.get(s.session_id)
        if live is not None:
            self._touch(s.session_id)
            return live
        self._evict()
        self._sessions[s.session_id] = s
        self._touch(s.session_id)
        return s

    def new_clock(self) -> GameClock:
        return self._clock_factory()

    def save_all(self) -> None:
        """메모리에 있는 세션을 파일에 옮긴다. 엔딩을 본 것과 오래된 것은 지운다."""
        if self.file is None:
            return
        for s in list(self._sessions.values()):
            self.file.save(s)
        self.file.expire(self.idle_ttl_sec)


def _new_chatter() -> ChatterState:
    from app.game.chatter import ChatterState  # chatter가 session을 다시 불러오므로 늦게 가져온다

    return ChatterState()


def _new_rule_state() -> RuleState:
    from app.game.rules import RuleState  # rules가 ai를 거쳐 session을 다시 불러오므로 늦게 가져온다

    return RuleState()
