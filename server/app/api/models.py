"""API 입출력 모델 (명세 v0 초안).

원칙
- 클라이언트로 나가는 모델에는 **플레이어가 화면에서 볼 수 있는 것만** 둔다.
  진상(facts), 규칙 작성자·버릇·동기, 본명, 신뢰도, flag, 비밀은 절대 넣지 않는다 (CLAUDE.md 원칙 1·3).
- 상태 변경은 서버가 판정하고, 클라이언트는 결과(state_patch, 이벤트)만 받는다.
- SSE 이벤트는 `type` 필드로 구분하는 합집합이다 (architecture 6장).
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

# ----------------------------------------------------------------------------- 공통


class ApiModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


Difficulty = Literal["story", "normal", "nightmare"]
Screen = Literal[
    "member_check",  # Y2K 회원정보 재확인
    "modem",
    "main_menu",
    "club",
    "chat_room",
    "bbs",
    "archive",
    "homepage",
    "letter",
    "rule_note",
    "room_vhs",
    "offline",  # 4막 PC방
    "ending",
]
Channel = Literal["room", "whisper", "offline"]


class ErrorBody(ApiModel):
    """오류 응답. message는 개발용이며 게임 화면에 그대로 띄우지 않는다."""

    code: str = Field(examples=["session_not_found"])
    message: str


# ----------------------------------------------------------------------------- 화면에 보이는 것들


class ClueView(ApiModel):
    id: str
    name: str
    description: str


class LetterLine(ApiModel):
    no: int
    # None = 빈 번호 (v2의 8~10번). 규칙 10은 서버가 생성해 채운다
    text: str | None
    struck: bool = False


class LetterView(ApiModel):
    """받은 편지 한 통. 규칙의 작성자·출처·버릇은 포함하지 않는다."""

    version: str = Field(examples=["v1"])
    from_handle: str = Field(description="보낸 사람 대화명. v4는 빈 문자열")
    received_at: str = Field(description="게임 시각 YYYY-MM-DDTHH:MM")
    header: str
    lines: list[LetterLine]
    footer: str
    corruption: int = Field(0, ge=0, description="글자 깨짐 단계 (벌칙). 0이면 깨끗함")


RuleNoteStatus = Literal["real", "fake", "unknown"]


class RuleNoteEntry(ApiModel):
    rule_no: int
    status: RuleNoteStatus = "unknown"
    author_guess: str | None = Field(
        None, description="플레이어가 적은 작성자 대화명, 또는 'none'(작성자 없음)"
    )
    memo: str = ""
    accused: bool = Field(False, description="4막 지목을 이미 썼는지 (규칙당 1회)")


class RoomView(ApiModel):
    room_id: str = Field(examples=["room3"])
    members: list[str] = Field(description="대화명 목록")
    displayed_count: int = Field(description="화면 인원 표시. 목록 수와 다를 수 있다")


class ChulgeunGreetingView(ApiModel):
    at: str = Field(description="게시 시각 YYYY-MM-DDTHH:MM")
    place: str = Field(description="접속 위치 표시 (회사, PC방, 집, 반지하)")


class AnomalyView(ApiModel):
    """지금 세상이 어떻게 이상해져 있는가 (코드 스케줄). 이유나 정체는 담지 않는다."""

    hgxwch_count: int | None = Field(None, description="HGXWCH 회원 검색 수. 아직 아무도 안 찾았으면 null")
    photo_stage: Literal["none", "back_small", "album_past", "lens_front", "all_faces"] = "none"
    chulgeun_greetings: list[ChulgeunGreetingView] = Field([], description="오늘 올라온 출근중의 인사")


class LineView(ApiModel):
    """전화선 상태. 도수가 오르면 전화 요금이 오른다 (1도수 45원). no_carrier여도 접속과 대화는 이어진다."""

    units: int = Field(ge=0, description="이번 판의 통화 도수")
    units_max: int | None = Field(None, description="이번 판의 도수 한도. 한도가 없으면 null")
    state: Literal["open", "no_carrier"] = "open"


class MemoItem(ApiModel):
    """주인공이 모니터 옆 종이에 적어 둔 할 일 한 줄. 지금 무엇을 하면 되는지를 주인공의 말로 적는다."""

    id: str
    text: str = Field(examples=["은하수 어디 갔는지 물어보기"])
    done: bool = Field(False, description="다 한 일. 지우지 않고 줄을 긋는다")


class SessionState(ApiModel):
    """클라이언트에 보여도 되는 게임 상태 전부."""

    session_id: str
    act: int = Field(ge=1, le=4)
    night: str = Field(examples=["n1"])
    scene: str | None = Field(None, description="4막 장면 id (sc_home, sc_pcbang)")
    game_clock: str = Field(description="게임 시각 YYYY-MM-DDTHH:MM:SS")
    countdown_seconds: int | None = Field(None, description="96시간 카운트다운 남은 초. 편지 전에는 null")
    difficulty: Difficulty
    handle: str | None = Field(None, description="플레이어 대화명 (★ 포함)")
    screen: Screen
    connected: bool
    room: RoomView | None = None
    clues: list[ClueView] = []
    letters: list[str] = Field([], description="받은 편지 버전 id. 본문은 GET letters")
    rule_notes: list[RuleNoteEntry] = []
    memo: list[MemoItem] = Field([], description="모니터 옆 할 일 종이. 이 밤에 적힌 것만, 적힌 순서대로")
    unlocked_areas: list[str] = []
    ending: str | None = None
    anomalies: AnomalyView | None = None
    line: LineView | None = Field(None, description="전화선 상태 (전화 요금, NO CARRIER 표시)")


class SessionStatePatch(ApiModel):
    """state_patch 이벤트. 있는 필드만 바뀐 것."""

    act: int | None = None
    night: str | None = None
    scene: str | None = None
    game_clock: str | None = None
    countdown_seconds: int | None = None
    handle: str | None = None
    screen: Screen | None = None
    connected: bool | None = None
    room: RoomView | None = None
    letters: list[str] | None = None
    rule_notes: list[RuleNoteEntry] | None = None
    memo: list[MemoItem] | None = None
    unlocked_areas: list[str] | None = None
    ending: str | None = None
    line: LineView | None = None


# ----------------------------------------------------------------------------- 세션


class CreateSessionRequest(ApiModel):
    difficulty: Difficulty = "normal"
    record_input: bool = Field(True, description="입력 기록 남기기 (플레이어 흔적 시스템). 끄면 대체 문장")


class CreateSessionResponse(ApiModel):
    session_id: str
    token: str = Field(description="이후 요청의 X-Session-Token 헤더 값")
    state: SessionState


# ----------------------------------------------------------------------------- 메시지


class SaveSessionResponse(ApiModel):
    blob: str | None = Field(
        description="암호화한 진행 상황. 브라우저에 두었다가 restore로 돌려보낸다. 맡길 것이 없으면 null"
    )


class RestoreSessionRequest(ApiModel):
    blob: str = Field(min_length=1, max_length=524288)


class SendMessageRequest(ApiModel):
    channel: Channel
    to: str | None = Field(None, description="귓속말 대상 대화명. channel=whisper일 때 필수")
    text: str = Field(min_length=1, max_length=200)
    client_msg_id: str = Field(description="클라이언트가 만든 id. 중복 전송 방지")


# ----------------------------------------------------------------------------- SSE 이벤트


class NpcTypingEvent(ApiModel):
    type: Literal["npc_typing"] = "npc_typing"
    handle: str
    typing: bool = Field(description="true면 '입력 중…' 표시, false면 숨김")


class NpcMessageEvent(ApiModel):
    type: Literal["npc_message"] = "npc_message"
    handle: str
    channel: Channel
    message_id: str
    chunk: str
    done: bool
    stamp: str | None = Field(None, description="메시지 앞 날짜 표시. 보통 null, 예외적으로 '97/12/21'")


class NpcJoinEvent(ApiModel):
    type: Literal["npc_join"] = "npc_join"
    handle: str


class NpcLeaveEvent(ApiModel):
    type: Literal["npc_leave"] = "npc_leave"
    handle: str


class SystemEvent(ApiModel):
    type: Literal["system"] = "system"
    text: str = Field(examples=["*** 쪽지가 도착했습니다 ***"])


class RuleViolationEvent(ApiModel):
    type: Literal["rule_violation"] = "rule_violation"
    rule_no: int
    consequence: Literal["warning", "screen_fx_light", "screen_fx_heavy", "letter_corruption", "disconnect"]


class ClueUnlockedEvent(ApiModel):
    type: Literal["clue_unlocked"] = "clue_unlocked"
    clue: ClueView


class DirectionEvent(ApiModel):
    """연출 트리거 (audio_duck, fx_ramp, mirror_typing 등). payload는 content의 연출 단계 그대로."""

    type: Literal["event"] = "event"
    event_id: str
    step: str = Field(examples=["audio_duck"])
    payload: dict[str, object] = {}


class _Story(ApiModel):
    """content의 연출 단계 중 클라이언트로 보내는 것 (shared StoryEvent). step으로 구분한다."""

    model_config = ConfigDict(
        extra="forbid",
        populate_by_name=True,
        # step은 기본값이 있어도 명세에서는 필수 (shared와 같게)
        json_schema_extra=lambda schema: schema.setdefault("required", []).append("step"),  # type: ignore[arg-type]
    )
    type: Literal["event"] = "event"
    event_id: str


class StorySystemMsgStep(_Story):
    step: Literal["system_msg"] = "system_msg"
    text: str


_HANDLE_DOC = (
    "화면에 찍을 대화명. 서버가 characters의 handle로 채운다. "
    "없으면 클라이언트는 npc id를 쓰지 않고 줄을 건너뛴다"
)


class StoryChatStep(_Story):
    step: Literal["chat"] = "chat"
    npc: str
    handle: str | None = Field(None, description=_HANDLE_DOC)
    line: str
    scripted: bool
    channel: Literal["room", "whisper"] = "room"


class StoryTypingStep(_Story):
    step: Literal["typing"] = "typing"
    npc: str
    handle: str | None = Field(None, description=_HANDLE_DOC)
    sec: float | None = Field(None, ge=0)


class StoryMirrorTypingStep(_Story):
    step: Literal["mirror_typing"] = "mirror_typing"
    sec: float | None = Field(None, ge=0)
    while_: Literal["player_typing"] | None = Field(None, alias="while", serialization_alias="while")


class StoryEchoPlayerStep(_Story):
    step: Literal["echo_player"] = "echo_player"
    text: str


class StoryAudioDuckStep(_Story):
    step: Literal["audio_duck"] = "audio_duck"
    layers: list[str]
    sec: float | None = Field(None, ge=0)
    hold: bool | None = None
    one_by_one: bool | None = None
    over_sec: float | None = Field(None, ge=0)


class StoryAudioReleaseStep(_Story):
    step: Literal["audio_release"] = "audio_release"
    sec: float = Field(ge=0)


class StoryFxRampStep(_Story):
    step: Literal["fx_ramp"] = "fx_ramp"
    to: str
    sec: float = Field(ge=3)


class StorySfxStep(_Story):
    step: Literal["sfx"] = "sfx"
    name: str


class StoryScreenStep(_Story):
    step: Literal["screen"] = "screen"
    name: str


class StoryOffscreenVoiceStep(_Story):
    step: Literal["offscreen_voice"] = "offscreen_voice"
    text: str


class StoryMonologueStep(_Story):
    step: Literal["monologue"] = "monologue"
    lines: list[str]


class StoryClockStep(_Story):
    step: Literal["clock"] = "clock"
    mode: Literal["force", "advance"]
    time: str | None = Field(None, pattern=r"^[0-2][0-9]:[0-5][0-9]$")
    minutes: float | None = Field(None, ge=0)


class StoryLetterStep(_Story):
    step: Literal["letter"] = "letter"
    version: str


class StoryClueStep(_Story):
    step: Literal["clue"] = "clue"
    clue_id: str


# 4막 연출 (content/acts/act4.yaml)
class StoryNarrationStep(_Story):
    step: Literal["narration"] = "narration"
    text: str


class StoryLightsOffStep(_Story):
    step: Literal["lights_off"] = "lights_off"
    one_by_one: bool | None = None
    over_sec: float | None = Field(None, ge=0)


class StoryLaptopClockStep(_Story):
    step: Literal["laptop_clock"] = "laptop_clock"
    text: str


class StoryLaptopScreenStep(_Story):
    step: Literal["laptop_screen"] = "laptop_screen"
    color_shift: str
    over_sec: float | None = Field(None, ge=0)


class StoryScreenInsertStep(_Story):
    step: Literal["screen_insert"] = "screen_insert"
    text: str
    from_id: str | None = None


class StorySlowTurnStep(_Story):
    step: Literal["slow_turn"] = "slow_turn"
    target: str
    duration_sec: float = Field(ge=0)


class StoryChoiceOption(ApiModel):
    id: Literal["mc_send", "mc_keep", "mc_tell", "mc_page"]
    label: str


class StoryChoiceStep(_Story):
    """지금 보이는 선택지만. 조건 미충족·숨김 선택지는 보내지 않는다."""

    step: Literal["choice"] = "choice"
    options: list[StoryChoiceOption]


# 2~4막 연출 (content/acts/act2~4.yaml). 개발 메모(note)는 보내지 않는다
class StoryPlayAudioStep(_Story):
    step: Literal["play_audio"] = "play_audio"
    asset: str
    sec: float | None = Field(None, ge=0)
    quiet: bool | None = None


class StoryVhsStillStep(_Story):
    step: Literal["vhs_still"] = "vhs_still"
    still: str


class StoryTextInsertStep(_Story):
    step: Literal["text_insert"] = "text_insert"
    text: str


class StoryNoteFromStep(_Story):
    """쪽지 본문. 보낸 사람 대화명은 서버가 채운다."""

    step: Literal["note_from"] = "note_from"
    npc: str
    handle: str
    text: str


class StoryListRevealStep(_Story):
    step: Literal["list_reveal"] = "list_reveal"
    title: str
    names: list[str]


class StoryInputPrefillStep(_Story):
    """입력창에 글자가 스스로 쳐진다. text는 PII 필터를 통과한 플레이어 흔적."""

    step: Literal["input_prefill"] = "input_prefill"
    text: str
    typing: Literal["slow", "normal"] = "slow"


class StoryRoomVhsFocusStep(_Story):
    step: Literal["room_vhs_focus"] = "room_vhs_focus"
    target: str


class StoryRoomVhsPlayStep(_Story):
    step: Literal["room_vhs_play"] = "room_vhs_play"
    duration_sec: int = Field(ge=1, le=600)
    camera: Literal["center", "toward_door", "at_door"]
    door_light: bool = Field(False, description="마지막 프레임에 문틈 아래로 빛이 새어 나온다")


StoryEvent = Annotated[
    StorySystemMsgStep
    | StoryChatStep
    | StoryTypingStep
    | StoryMirrorTypingStep
    | StoryEchoPlayerStep
    | StoryAudioDuckStep
    | StoryAudioReleaseStep
    | StoryFxRampStep
    | StorySfxStep
    | StoryScreenStep
    | StoryOffscreenVoiceStep
    | StoryMonologueStep
    | StoryClockStep
    | StoryLetterStep
    | StoryClueStep
    | StoryLightsOffStep
    | StoryLaptopClockStep
    | StoryLaptopScreenStep
    | StoryNarrationStep
    | StoryScreenInsertStep
    | StorySlowTurnStep
    | StoryChoiceStep
    | StoryPlayAudioStep
    | StoryVhsStillStep
    | StoryTextInsertStep
    | StoryNoteFromStep
    | StoryListRevealStep
    | StoryInputPrefillStep
    | StoryRoomVhsFocusStep
    | StoryRoomVhsPlayStep,
    Field(discriminator="step"),
]


class StatePatchEvent(ApiModel):
    type: Literal["state_patch"] = "state_patch"
    patch: SessionStatePatch


# 판별자(type)는 build_openapi가 명세에 붙인다 (event는 step 판별 StoryEvent를 품어 직접 못 그림).
PLAIN_SSE_EVENTS = (
    NpcTypingEvent,
    NpcMessageEvent,
    NpcJoinEvent,
    NpcLeaveEvent,
    SystemEvent,
    RuleViolationEvent,
    ClueUnlockedEvent,
    StatePatchEvent,
)
SseEvent = (
    NpcTypingEvent
    | NpcMessageEvent
    | NpcJoinEvent
    | NpcLeaveEvent
    | SystemEvent
    | RuleViolationEvent
    | ClueUnlockedEvent
    | StoryEvent
    | StatePatchEvent
)


# ----------------------------------------------------------------------------- 조사 행동


class SignupAction(ApiModel):
    """1막 Y2K 회원정보 재확인. 생년월일은 장식이라 받지 않는다."""

    type: Literal["signup"] = "signup"
    real_name: str = Field(min_length=1, max_length=10)
    handle: str = Field(min_length=1, max_length=12)


class ReadPostAction(ApiModel):
    type: Literal["read_post"] = "read_post"
    post_id: str


class OpenLogAction(ApiModel):
    type: Literal["open_log"] = "open_log"
    log_id: str


class ListLogsAction(ApiModel):
    """새벽세시 자료실 파일 목록 (비밀번호로 연 뒤). 날짜순 log_id. 닫혀 있으면 accepted=false."""

    type: Literal["list_logs"] = "list_logs"


class ViewServerLogsAction(ApiModel):
    """누리넷 서버 로그 뷰어 (3막부터). month 없이 보내면 달 목록만, month를 주면 그 달을 연다."""

    type: Literal["view_server_logs"] = "view_server_logs"
    month: str | None = Field(None, pattern=r"^\d{4}-\d{2}$", examples=["1997-12"])


class SendNoteAction(ApiModel):
    """쪽지 보내기."""

    type: Literal["send_note"] = "send_note"
    to: str
    text: str = Field(min_length=1, max_length=400)


class ChangeHandleAction(ApiModel):
    """/대화명 (★ 붙이기 포함)."""

    type: Literal["change_handle"] = "change_handle"
    handle: str = Field(min_length=1, max_length=12)


class MoveAction(ApiModel):
    """화면 이동. 규칙 7은 대화방에 있을 때만 판정하므로 서버가 위치를 알아야 한다."""

    type: Literal["move"] = "move"
    screen: Screen


class CommandAction(ApiModel):
    """/저장로그, /정보 대상 같은 명령어."""

    type: Literal["command"] = "command"
    command: str = Field(examples=["/정보"])
    target: str | None = None


class MediaAction(ApiModel):
    """소리 재생기, VHS 영상, 사진 확대, 자료실 미리듣기."""

    type: Literal["media"] = "media"
    action: Literal["play", "reverse_play", "play_video", "zoom", "preview"]
    target: str
    region: str | None = None


class PasswordAction(ApiModel):
    """비밀 게시판·자료실 비밀번호. 판정은 서버."""

    type: Literal["password"] = "password"
    target: str = Field(examples=["homepage_secret"])
    value: str = Field(max_length=20)


class RuleNoteAction(ApiModel):
    type: Literal["rule_note"] = "rule_note"
    entry: RuleNoteEntry


class LetterEditAction(ApiModel):
    """받은 편지를 지운다 (규칙 2: 버리거나 찢거나 낙서하지 마십시오). delete_letter는 편지 하나를, delete_line은 본문 한 줄(line_no)을 지운다. 위반 판정과 편지가 남는지는 서버가 정하고, 바뀌면 state_patch(letters)로 알린다. 받지 않은 편지면 accepted=false."""  # noqa: E501

    type: Literal["letter_edit"] = "letter_edit"
    version: str = Field(examples=["v1"])
    kind: Literal["delete_letter", "delete_line"]
    line_no: int | None = Field(None, ge=1, description="delete_line일 때 지울 줄 (LetterLine.no)")


class SignGuestbookAction(ApiModel):
    """은하수 홈페이지 방명록에 글을 남긴다. 하룻밤에 하나. 이미 남겼거나 남길 수 없는 글이면 accepted=false. 남긴 글은 homepage/hp_guestbook 본문에 나온다."""  # noqa: E501

    type: Literal["sign_guestbook"] = "sign_guestbook"
    text: str = Field(min_length=1, max_length=60)


class AccuseAction(ApiModel):
    """4막 규칙 작성자 지목. 규칙당 1회."""

    type: Literal["accuse"] = "accuse"
    rule_no: int
    accused_handle: str = Field(description="지목한 대화명 또는 'none'(작성자 없음)")


class InputTraceAction(ApiModel):
    """입력창 흔적 (architecture 5.9). record_input=false면 서버가 버린다."""

    type: Literal["input_trace"] = "input_trace"
    deleted_text: str | None = Field(
        None, max_length=200, description="전송 없이 지운 문장(2자 이상의 최장값)"
    )
    hesitation_ms: int | None = Field(None, ge=0)
    chars_per_sec: float | None = Field(None, ge=0)


Action = Annotated[
    SignupAction
    | ReadPostAction
    | OpenLogAction
    | ViewServerLogsAction
    | ListLogsAction
    | SendNoteAction
    | ChangeHandleAction
    | MoveAction
    | CommandAction
    | MediaAction
    | PasswordAction
    | RuleNoteAction
    | AccuseAction
    | InputTraceAction
    | LetterEditAction
    | SignGuestbookAction,
    Field(discriminator="type"),
]


class PostView(ApiModel):
    id: str
    board: str
    handle: str
    date: str
    title: str
    body: str


class LogView(ApiModel):
    id: str
    lines: list[str]


class ServerLogMonth(ApiModel):
    month: str = Field(description="YYYY-MM")
    connections: int = Field(ge=0, description="그 달의 접속 기록 수")


class ServerLogView(ApiModel):
    months: list[ServerLogMonth] = Field(description="볼 수 있는 달, 오래된 순")
    opened: str | None = Field(None, description="이번에 연 달 (month를 보냈을 때)")


class ActionResult(ApiModel):
    accepted: bool = Field(description="false면 아무 일도 없었다 (틀린 비밀번호 등)")
    events: list[SseEvent] = Field(
        [], description="이 행동으로 생긴 이벤트. 시간이 걸리는 연출은 GET events로 온다"
    )
    post: PostView | None = None
    log: LogView | None = None
    server_log: ServerLogView | None = None
    log_ids: list[str] | None = Field(None, description="list_logs 결과: 열 수 있는 자료실 파일 id, 날짜순")


# ----------------------------------------------------------------------------- 게시판·홈페이지·편지


class PostSummary(ApiModel):
    id: str
    board: str
    handle: str
    date: str
    title: str
    read: bool


class BbsSearchResponse(ApiModel):
    query: str
    total: int
    posts: list[PostSummary]


class HomepagePage(ApiModel):
    page: str
    html: str = Field(description="1999년식 HTML 조각. 클라이언트가 홈페이지 렌더러로 그린다")


# ----------------------------------------------------------------------------- 밤 넘기기·선택


class AdvanceResponse(ApiModel):
    state: SessionState
    monologue: list[str] = Field([], description="밤 끝 독백")


ChoiceId = Literal["mc_send", "mc_keep", "mc_tell", "mc_page"]


class ChoiceRequest(ApiModel):
    choice: ChoiceId
    recipients: list[str] = Field([], description="mc_send: 편지 받을 대화명", max_length=7)
    reply_text: str | None = Field(None, max_length=200, description="mc_page: 엔딩 D 답장. 판정 없이 기록만")


class ChoiceResponse(ApiModel):
    ending: Literal["A", "B", "C", "D", "bad"] | None = Field(None, description="아직 엔딩이 아니면 null")
    epilogue: list[StoryEvent] = Field(
        [],
        description=(
            "엔딩 확정 시 2007년 에필로그 연출. 서비스 종료 공지(system_msg)와 마지막 접속(monologue). "
            "엔딩이 아니면 빈 배열"
        ),
    )
    scene: list[StoryEvent] = Field(
        [],
        description=(
            "엔딩 장면. 고른 직후, 2007년 공지(epilogue) 전에 한 줄씩 보여 준다. 한꺼번에 오므로 "
            "읽을 시간은 클라이언트가 둔다"
        ),
    )
    outside_help: str | None = Field(
        None,
        description=(
            "reply_text가 정말로 힘들다는 말일 때 엔딩 장면보다 먼저 띄울 게임 밖 상담 안내 "
            "(`/messages`의 system 이벤트와 같은 문장). 아니면 null"
        ),
    )
    state: SessionState
