"""content/ YAML·Markdown 파일의 Pydantic 스키마.

원칙
- 모양(필드 이름, 타입, 필수 여부)은 여기서 검사한다. 모르는 필드는 거부한다(extra="forbid").
- 조건·효과·연출 단계는 키 하나짜리 사전의 목록이라 모양만 확인하고,
  어휘와 id 참조는 grammar.py, refs.py에서 검사한다.
- 이 파일은 content를 고치지 않는다. 안 맞으면 로더가 보고한다.
"""

from __future__ import annotations

import re
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

# ----------------------------------------------------------------------------- 공통 타입

_HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
_ISO_MINUTE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$")


def _check_hhmm(v: str) -> str:
    if not _HHMM.match(v):
        raise ValueError(f"게임 시각은 HH:MM 형식이어야 함: {v!r}")
    return v


def _check_iso_minute(v: str) -> str:
    if not _ISO_MINUTE.match(v):
        raise ValueError(f"날짜 시각은 YYYY-MM-DDTHH:MM 형식이어야 함: {v!r}")
    return v


def _check_condition(v: dict[str, Any]) -> dict[str, Any]:
    """조건의 골격만 검사한다: all/any는 사전 목록, not은 사전."""
    if not v:
        raise ValueError("빈 조건")
    for key in ("all", "any"):
        if key in v:
            items = v[key]
            if not isinstance(items, list) or not items:
                raise ValueError(f"{key}는 비어 있지 않은 목록이어야 함")
            for item in items:
                if not isinstance(item, dict):
                    raise ValueError(f"{key}의 항목은 조건 사전이어야 함: {item!r}")
                _check_condition(item)
    if "not" in v:
        if not isinstance(v["not"], dict):
            raise ValueError("not은 조건 사전이어야 함")
        _check_condition(v["not"])
    return v


def _check_step(v: dict[str, Any]) -> dict[str, Any]:
    if not v:
        raise ValueError("빈 단계/효과")
    return v


HHMM = Annotated[str, AfterValidator(_check_hhmm)]
IsoMinute = Annotated[str, AfterValidator(_check_iso_minute)]
Condition = Annotated[dict[str, Any], AfterValidator(_check_condition)]
# 효과·연출 단계: 보통 키 하나짜리 사전. if/then/else 같은 예외는 grammar.py가 다룬다.
Step = Annotated[dict[str, Any], AfterValidator(_check_step)]

ClueId = Annotated[str, Field(pattern=r"^c_[a-z0-9_]+$")]
EventId = Annotated[str, Field(pattern=r"^ev_[a-z0-9_]+$")]
FactId = Annotated[str, Field(pattern=r"^f_[a-z0-9_]+$")]
RuleId = Annotated[str, Field(pattern=r"^r\d+$")]
VersionId = Annotated[str, Field(pattern=r"^v\d+$")]
SecretId = Annotated[str, Field(pattern=r"^s_[a-z0-9_]+$")]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


# ----------------------------------------------------------------------------- facts/truth.yaml


class TimelineEntry(Strict):
    at: str
    what: str


class Fact(Strict):
    id: FactId
    text: str


class Twist(Strict):
    id: str
    act: int
    reveals: list[FactId]
    sequence: list[str] = []
    note: str | None = None


class Truth(Strict):
    world: dict[str, str]
    real_names: dict[str, str]
    player_background: list[str]
    timeline: list[TimelineEntry]
    facts: list[Fact]
    unexplained: list[str]
    twists: list[Twist]


# ----------------------------------------------------------------------------- rules/rules.yaml


class Tell(Strict):
    kind: Literal["decoy", "perfect", "pisces_typo", "symbol", "precision", "oldword", "spelling", "player"]
    detail: str


class Detection(Strict):
    type: Literal["action", "code", "none", "choice"]
    check: str | None = None
    not_in_room: str | None = None

    @model_validator(mode="after")
    def _check_needs_text(self) -> Detection:
        if self.type != "none" and not self.check:
            raise ValueError(f"detection.type={self.type}이면 check 설명이 필요함")
        return self


class RuleReaction(Strict):
    event: EventId
    note: str | None = None


class Rule(Strict):
    id: RuleId
    no: int
    text: str
    origin: Literal["original", "added", "unknown"]
    author: str | None = None
    first_version: VersionId
    added_at: IsoMinute | None = None
    motive: str | None = None
    tell: Tell | None = None
    detection: Detection
    reaction: RuleReaction | None = None
    note: str | None = None
    # 규칙 10처럼 플레이어 흔적에서 만들어지는 규칙
    generated: bool = False
    source: str | None = None
    fallback_if_none: str | None = None

    @model_validator(mode="after")
    def _check_origin(self) -> Rule:
        if self.origin == "added" and not self.author:
            raise ValueError(f"{self.id}: origin=added면 author가 필요함")
        if self.origin != "added" and self.author:
            raise ValueError(f"{self.id}: origin={self.origin}인데 author가 있음")
        if self.id != f"r{self.no}":
            raise ValueError(f"{self.id}: id와 no({self.no})가 다름")
        if self.generated and not self.source:
            raise ValueError(f"{self.id}: generated 규칙은 source가 필요함")
        return self


class StruckRule(Strict):
    no: int
    text: str
    first_version: VersionId
    note: str | None = None


class VersionReceived(Strict):
    act: str
    from_: str | None = Field(default=None, alias="from")
    at: IsoMinute | None = None


class LetterVersion(Strict):
    id: VersionId
    rules: list[RuleId]
    struck: list[int] = []
    received: VersionReceived
    note: str | None = None
    display: str | None = None


class RulesFile(Strict):
    header: str
    footer: str
    rules: list[Rule]
    struck: list[StruckRule] = []
    versions: list[LetterVersion]
    reactions: dict[EventId, str]


# ----------------------------------------------------------------------------- config/difficulty.yaml


class BadEndingRule(Strict):
    total_violations_gte: int


class DifficultyMode(Strict):
    label: str
    default: bool = False
    warn_before_violation: bool
    wait_player_sec: int
    greeting_window_sec: int
    bad_ending: Literal[False] | BadEndingRule
    rule_note: Literal["auto", "manual_with_hints", "manual"]


class Penalty(Strict):
    on_violation_in_night: int
    effects: list[str]
    note: str | None = None


class LeakTerms(Strict):
    """사실별 누설 낱말 (config/leak_terms.yaml). 검증기 전용, 프롬프트에 넣지 않는다.

    NPC가 아직 말하면 안 되는 사실의 낱말이 응답에 나오면 누설로 본다.
    """

    terms: dict[FactId, list[str]] = Field(default_factory=dict)


MEMO_LINE_MAX = 22  # 모니터 옆 종이 한 줄에 들어가는 글자 수


class MemoLine(Strict):
    """할 일 종이 한 줄 (config/memo.yaml). when이 맞으면 적히고 done_when이 맞으면 줄이 그어진다."""

    id: str
    nights: list[str] = Field(min_length=1)
    text: str = Field(min_length=1)
    when: Condition | None = None
    done_when: Condition | None = None
    gone_when: Condition | None = None

    @model_validator(mode="after")
    def _fits_one_line(self) -> MemoLine:
        if len(self.text.format(notes=12, rules=12)) > MEMO_LINE_MAX:
            raise ValueError(f"{self.id}: 한 줄 {MEMO_LINE_MAX}자를 넘는다")
        return self


class MemoFile(Strict):
    items: list[MemoLine] = Field(default_factory=list)


class GuestbookReplies(Strict):
    """방명록에 플레이어가 남긴 글에 달리는 답글 (config/guestbook.yaml). 남긴 차례대로 쓴다."""

    handle: str = "은하수"
    fixed: list[str] = Field(min_length=1)
    clean: list[str] = Field(min_length=1)
    unread: str = Field(min_length=1)

    @model_validator(mode="after")
    def _fills(self) -> GuestbookReplies:
        for line in self.fixed:
            line.format(wrong="가", right="나", topic="는")
        return self


class Difficulty(Strict):
    modes: dict[str, DifficultyMode]
    penalties: list[Penalty]
    excluded_from_count: list[RuleId]

    @model_validator(mode="after")
    def _one_default(self) -> Difficulty:
        defaults = [k for k, m in self.modes.items() if m.default]
        if len(defaults) != 1:
            raise ValueError(f"기본 난이도는 정확히 하나여야 함: {defaults}")
        return self


# ----------------------------------------------------------------------------- characters/*.yaml


class Speech(Strict):
    rules: list[str]
    examples: list[str] = Field(min_length=1)


class Lie(Strict):
    about: FactId
    claim: str


class Secret(Strict):
    id: SecretId
    fact: FactId | None = None
    rule_author: RuleId | None = None
    text: str | None = None
    reveal_when: Condition
    # 비밀이 열리기 전에는 대사에 나오면 안 되는 핵심 낱말 (예: '해고'). 사실 문장과 겹침 검사로는
    # 한 낱말 누설을 못 잡아서 둔다. 열리면 풀린다
    leak_terms: list[str] = []

    @model_validator(mode="after")
    def _has_content(self) -> Secret:
        if not (self.fact or self.rule_author or self.text):
            raise ValueError(f"{self.id}: fact, rule_author, text 중 하나는 있어야 함")
        return self


class Appearance(Strict):
    event: EventId
    act: str
    note: str | None = None


class Character(Strict):
    id: str
    handle: str
    nicknames: list[str] = []  # 대화명 말고 이 사람을 부르는 말 ('시삽', '아저씨')
    role: str
    # None(생략) = LLM이 연기하는 NPC. script = 정해진 문장만. none = 대사 없음
    controlled_by: Literal["script", "none"] | None = None
    real_name_ref: str | None = None
    age: int | None = None
    age_1997: int | None = None
    profile: str | None = None  # 설계 메모 (비밀 포함). 프롬프트에 넣지 않는다
    # 프롬프트에 들어가는 인물 소개. 공개해도 되는 것만 (CLAUDE.md 원칙 3)
    public_profile: str | None = None
    daily_life: list[str] = []
    daily_life_before: list[str] = []
    speech: Speech | None = None
    hides: str | None = None
    rules_written: list[RuleId] = []
    target_of: RuleId | None = None
    uncanny: dict[str, str] = {}
    knows: list[FactId] = []
    lies: list[Lie] = []
    secrets: list[Secret] = []
    # 사실 id, 'real_names.*', 또는 자유 문장
    never_say: list[str] = []
    trust_initial: int | None = Field(default=None, ge=0, le=100)
    active_until: str | None = None
    appearance: dict[str, str] = {}
    # 스크립트 전용 존재
    behavior: list[str] = []
    lines: list[str] | dict[str, list[str]] = []
    appearances: list[Appearance] = []
    search_count: dict[str, int] = {}
    appears_in: list[str] = []
    typo_signature: str | None = None
    note: str | None = None

    @property
    def uses_llm(self) -> bool:
        return self.controlled_by is None

    def called_in(self, text: str) -> bool:
        """이 말에서 이 사람을 불렀나 (대화명 또는 별명)."""
        return any(name in text for name in (self.handle, *self.nicknames))

    @model_validator(mode="after")
    def _llm_npc_fields(self) -> Character:
        if self.uses_llm:
            missing = [
                name
                for name, value in (
                    ("speech", self.speech),
                    ("real_name_ref", self.real_name_ref),
                    ("trust_initial", self.trust_initial),
                )
                if value is None
            ]
            if not self.never_say:
                missing.append("never_say")
            if missing:
                raise ValueError(f"{self.id}: LLM NPC에 필요한 필드 없음: {missing}")
        else:
            # 원칙 5.11: 스크립트 전용 존재에게 프롬프트 재료를 주지 않는다
            if self.knows or self.secrets or self.speech:
                raise ValueError(
                    f"{self.id}: controlled_by={self.controlled_by}인데 knows/secrets/speech가 있음"
                )
        return self


# ----------------------------------------------------------------------------- acts/*.yaml


class Clue(Strict):
    id: ClueId
    name: str
    description: str
    unlock_when: Condition | None = None


class Night(Strict):
    id: str = Field(pattern=r"^n\d+$")
    start: IsoMinute
    end: IsoMinute


class Presence(Strict):
    npc: str
    join: HHMM | Literal["never"]
    leave: HHMM | None = None
    note: str | None = None
    lurker: bool = False


class Outcome(Strict):
    id: str
    when: Condition
    effects: list[Step] = []
    note: str | None = None


class Event(Strict):
    id: EventId
    when: Condition | None = None
    type: str | None = None
    night: str | None = None
    scene: str | None = None
    channel: str | None = None
    npc: str | None = None
    screen: str | None = None
    mode: str | None = None
    twist: str | None = None
    secret: SecretId | None = None
    force_clock: HHMM | None = None
    tests_rules: list[RuleId] = []
    lines: list[str] = []
    opening: list[str] = []
    on_start: list[Step] = []
    sequence: list[Step] = []
    outcomes: list[Outcome] = []
    after: list[Step] = []
    effects: list[Step] = []
    max_npc_turns: int | None = None
    description: str | None = None
    # 이 이벤트 뒤에 회원들이 아는 것 (npc id 또는 all → 문장, NPC 프롬프트용). 이유·정체는 적지 않는다
    known: dict[str, str] = {}
    pacing: str | None = None
    hint: str | None = None
    optional_first_person: str | None = None
    note: str | None = None


class BbsPostRef(Strict):
    id: str = Field(pattern=r"^bbs_[a-z0-9_]+$")
    author: str
    date: str
    note: str | None = None


class BbsFiller(Strict):
    count: int
    themes: list[str]


class BbsPosts(Strict):
    required: list[BbsPostRef] = []
    filler: BbsFiller | None = None


class HomepageSecretPost(Strict):
    id: str
    date: str
    text: str


class HomepagePage(Strict):
    id: str
    notes: str | None = None
    password: str | None = None
    posts: list[HomepageSecretPost] = []


class Homepage(Strict):
    id: str
    pages: list[HomepagePage]


class ArchiveFile(Strict):
    id: str
    summary: str | None = None
    clue: ClueId | None = None
    count: int | None = None
    note: str | None = None


class Archive(Strict):
    password: str
    files: list[ArchiveFile]
    server_gap: str | None = None


class Scene(Strict):
    id: str
    time: str
    ui: str
    place: str | None = None


class Ending(Strict):
    id: str
    title: str
    when: Condition
    can_trigger_anytime: bool = False
    ending: str  # 설계 요약. 화면에는 scene이 나온다
    scene: list[Step] = []
    epilogue_2007: str
    note: str | None = None
    system: str | None = None


class Endings(Strict):
    priority: list[str]
    epilogue_frame: str
    items: list[Ending] = Field(alias="list")

    @model_validator(mode="after")
    def _priority_matches(self) -> Endings:
        ids = [e.id for e in self.items]
        if sorted(ids) != sorted(self.priority):
            raise ValueError(f"엔딩 priority {self.priority}와 목록 {ids}가 다름")
        return self


class Act(Strict):
    id: str = Field(pattern=r"^act\d+$")
    title: str
    situation: str | None = None  # 막이 시작될 때 회원들이 아는 것 (NPC 프롬프트용)
    night: Night | None = None
    nights: list[Night] = []
    topics: list[str]
    # 4막처럼 오프라인 장면만 있는 막은 출석표가 없다
    presence: list[Presence] | dict[str, list[Presence]] = []
    scenes: list[Scene] = []
    offline_cast: dict[str, str] = {}
    events: list[Event]
    clues: list[Clue]
    homepage: Homepage | None = None
    dawn_archive: Archive | None = None
    bbs_posts: BbsPosts | None = None
    endings: Endings | None = None
    act_complete_when: Condition | None = None
    next_act: str | None = None

    @model_validator(mode="after")
    def _night_or_nights(self) -> Act:
        if (self.night is None) == (not self.nights):
            raise ValueError(f"{self.id}: night와 nights 중 정확히 하나가 필요함")
        if isinstance(self.presence, dict):
            night_ids = {n.id for n in self.all_nights}
            unknown = set(self.presence) - night_ids
            if unknown:
                raise ValueError(f"{self.id}: presence에 없는 밤 {sorted(unknown)}")
        return self

    @property
    def all_nights(self) -> list[Night]:
        return [self.night] if self.night else list(self.nights)

    def presence_list(self) -> list[Presence]:
        if isinstance(self.presence, dict):
            return [p for items in self.presence.values() for p in items]
        return list(self.presence)


# ----------------------------------------------------------------------------- acts/common.yaml


class HorrorDirection(Strict):
    priority: list[str]
    no_jump_scares: Literal[True]
    rules: list[str]
    forbidden: list[str]
    dark_humor: str


class TellClue(Strict):
    id: ClueId
    name: str
    rule: RuleId | list[RuleId]
    requires_seen: list[str] = []
    unlock_when: Condition | None = None
    description: str = ""  # 푼 뒤 규칙 노트에 보이는 말. 플레이어가 본 두 가지를 나란히 놓기만 한다
    note: str | None = None

    @property
    def rules(self) -> list[str]:
        return [self.rule] if isinstance(self.rule, str) else list(self.rule)


class ReactionEvent(Strict):
    id: EventId
    when: Condition | None = None
    channel: str | None = None
    sequence: list[Step] = []
    effects: list[Step] = []
    note: str | None = None


class HintSystem(Strict):
    thresholds_game_minutes: dict[str, int]
    method: list[str]
    never: str
    act_end_safety: str


class Common(Strict):
    horror_direction: HorrorDirection
    # 플레이어 흔적·규칙 노트는 아직 서술형이라 모양만 받아 둔다
    player_traces: dict[str, Any]
    tell_clues: list[TellClue]
    reaction_events: list[ReactionEvent]
    reaction_clues: list[Clue]
    rule_note: dict[str, Any]
    hint_system: HintSystem


# ----------------------------------------------------------------------------- fallback/*.yaml


class ChatterLine(Strict):
    npc: str
    text: str = Field(min_length=1, max_length=120)
    gap: float = Field(ge=0, le=60, description="앞 줄 뒤 실제 초. 타자 시간은 따로 더한다")


class ChatterThread(Strict):
    """회원들끼리 주고받는 수다 한 줄기 (chatter/*.yaml). 정해진 문장만 쓴다."""

    id: Annotated[str, Field(pattern=r"^ch_[a-z0-9_]+$")]
    night: str | list[str]  # 여러 밤을 적으면 그중 먼저 맞는 밤에 한 번만 나온다
    when: Condition | None = None
    until: HHMM | None = None
    cast: list[str] = Field(min_length=1)
    lines: list[ChatterLine] = Field(min_length=1)
    # 플레이어가 전날까지 흘린 얘기를 꺼내는 줄기 (주제 이름은 game/recall.py TOPICS)
    recalls: str | None = None
    # 전날 02:22에 망설인 만큼에 따라 나오는 줄기. {wait}(초)와 {won}(통화료)을 쓸 수 있다
    waited: Literal["fast", "slow", "erased", "silent"] | None = None
    # 플레이어가 방금 대화방에서 낸 오타를 두고 하는 말. {wrong}과 {right}를 쓸 수 있다 (game/typo.py)
    typo: bool = False
    # 이용 현황을 읽은 플레이어에게 지운 말의 수를 묻는 줄기와, 답한 수에 따라 나오는 줄기 (game/tally.py)
    asks_erased: bool = False
    tally: Literal["zero", "honest", "grew", "under", "over"] | None = None
    whisper: bool = Field(default=False, description="귓속말로 한다. 한 사람만")
    absent: bool = Field(default=False, description="접속해 있지 않은 사람에게서 온다")
    again: bool = Field(default=False, description="이미 누가 물은 얘기여도 꺼낸다")
    answer: str | None = Field(
        default=None, max_length=120, description="플레이어가 대답하면 마지막에 말한 사람이 받는 말"
    )

    @property
    def nights(self) -> list[str]:
        return [self.night] if isinstance(self.night, str) else self.night

    @model_validator(mode="after")
    def _speakers_in_cast(self) -> ChatterThread:
        extra = {ln.npc for ln in self.lines} - set(self.cast)
        if extra:
            raise ValueError(f"{self.id}: cast에 없는 사람이 말한다: {sorted(extra)}")
        if self.whisper and len(self.cast) != 1:
            raise ValueError(f"{self.id}: 귓속말은 한 사람만 한다")
        if self.absent and not self.whisper:
            raise ValueError(f"{self.id}: 없는 사람은 귓속말로만 온다")
        if self.waited is None and any("{wait}" in ln.text or "{won}" in ln.text for ln in self.lines):
            raise ValueError(f"{self.id}: {{wait}}·{{won}}은 waited 줄기에서만 쓴다")
        if not self.typo and any("{wrong}" in ln.text or "{right}" in ln.text for ln in self.lines):
            raise ValueError(f"{self.id}: {{wrong}}·{{right}}는 typo 줄기에서만 쓴다")
        if self.tally is None and any("{count}" in ln.text for ln in self.lines):
            raise ValueError(f"{self.id}: {{count}}는 tally 줄기에서만 쓴다")
        if self.recalls is None and (self.again or self.answer and not self.asks_erased):
            raise ValueError(f"{self.id}: again·answer는 recalls와 함께 쓴다 (answer는 asks_erased도)")
        return self


class ChatterFile(Strict):
    threads: list[ChatterThread]


class SmallTalk(BaseModel):
    """npc_id → 잡담 주제 → 대사 목록 (smalltalk.yaml). 주제 이름은 game/topics.py SMALL_TALK."""

    model_config = ConfigDict(frozen=True)
    by_npc: dict[str, dict[str, Annotated[list[str], Field(min_length=1)]]] = {}


class FallbackLines(BaseModel):
    """npc_id → topic → 대사 목록. default는 필수."""

    model_config = ConfigDict(frozen=True)
    by_npc: dict[str, dict[str, list[str]]]

    @model_validator(mode="after")
    def _has_default(self) -> FallbackLines:
        for npc, topics in self.by_npc.items():
            if "default" not in topics or not topics["default"]:
                raise ValueError(f"{npc}: fallback default 대사가 없음")
            for topic, lines in topics.items():
                if not lines:
                    raise ValueError(f"{npc}.{topic}: 빈 대사 목록")
        return self


# ----------------------------------------------------------------------------- bbs/**/*.md


class BbsFrontMatter(Strict):
    id: str = Field(pattern=r"^bbs_[a-z0-9_]+$")
    board: Literal["자유게시판", "공지사항", "정보게시판"]
    author: str
    handle: str
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$")
    note: str | None = None


class BbsPost(Strict):
    meta: BbsFrontMatter
    title: str
    body: str
    path: str
