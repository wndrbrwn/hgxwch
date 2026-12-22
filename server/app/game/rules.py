"""규칙 엔진 v1: 편지 규칙 r1~r4를 코드로 판정한다 (CLAUDE.md 원칙 1, architecture 5.3).

- 판정에 LLM을 쓰지 않는다. 입력은 플레이어 행동·게임 시각·접속 상태뿐이다.
- 규칙 문안·반응·벌칙은 content(rules.yaml, difficulty.yaml)에서 읽는다. 여기에는 판정 로직만 있다.
- 판정 순서: 위반 감지 → (이야기 모드면 호출 쪽이 check로 미리 경고) → 벌칙 단계 → 작성자 반응 이벤트.
- 3번과 7번의 충돌은 의도된 설계라 해소하지 않는다.
- v2: r7(인사 제한 시간), r9(★ 대화명·귓속말), r11(인원 +1)을 더한다.
  r5·r6·r8·r10·r12는 판정 대상이 아니다(detection: none/choice).
- 시간이 걸리는 규칙(r7, r9)은 호출 쪽이 시한이 지났을 때 GreetingTimeout / StarTimeout을 넘긴다.
  엔진은 시계를 갖지 않는다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Literal

from app.ai.conditions import _clock_key
from app.content import ContentBundle
from app.content.schemas import Penalty
from app.textnorm import nfkc, squash

IMPLEMENTED: tuple[str, ...] = ("r1", "r2", "r3", "r4", "r7", "r9", "r11")
MAX_LETTERS = 7
LATE_ENTRY = "02:22"

Consequence = Literal["warning", "screen_fx_light", "screen_fx_heavy", "letter_corruption", "disconnect"]

# difficulty.yaml penalties.effects → API 결과(RuleViolationEvent.consequence)
_EFFECT_TO_CONSEQUENCE: dict[str, Consequence] = {
    "screen_fx_light": "screen_fx_light",
    "screen_fx_heavy": "screen_fx_heavy",
    "letter_corruption_plus_1": "letter_corruption",
    "forced_disconnect": "disconnect",
}


# ----------------------------------------------------------------------------- 관찰(입력)


@dataclass(frozen=True)
class PlayerMessage:
    channel: Literal["room", "whisper"]
    text: str
    to: str | None = None


@dataclass(frozen=True)
class UserJoined:
    handle: str
    hhmm: str  # 게임 시각
    in_room: bool = True  # 입장 순간 플레이어가 대화방 화면에 있는가 (r7은 그때만 판정)


@dataclass(frozen=True)
class UserLeft:
    handle: str


@dataclass(frozen=True)
class LetterSent:
    total_sent: int  # 이 전송을 포함한 누적 발송 수


@dataclass(frozen=True)
class LetterEdit:
    kind: Literal["delete_letter", "delete_line"]


@dataclass(frozen=True)
class GreetingTimeout:
    """입장자 handle에 대한 인사 제한 시간(greeting_window_sec)이 지났다."""

    handle: str


@dataclass(frozen=True)
class StarChanged:
    """대화명의 ★ 변화. handle이 None이면 플레이어 자신."""

    handle: str | None
    starred: bool


@dataclass(frozen=True)
class StarTimeout:
    """v3를 받은 뒤 게임 시간 30분이 지났다 (r9)."""


@dataclass(frozen=True)
class PhantomChanged:
    """대화방 인원 표시가 목록보다 한 명 많은 상태가 됐다/풀렸다 (r11)."""

    active: bool


Observation = (
    PlayerMessage
    | UserJoined
    | UserLeft
    | LetterSent
    | LetterEdit
    | GreetingTimeout
    | StarChanged
    | StarTimeout
    | PhantomChanged
)


# ----------------------------------------------------------------------------- 상태·결과


@dataclass(frozen=True)
class Violation:
    rule_id: str
    night: str
    counted: bool  # 총 위반 수(나쁜 엔딩)에 세는가
    night_index: int  # 그 밤의 몇 번째 벌칙 대상 위반인가 (0이면 벌칙 없음)
    consequences: tuple[Consequence, ...]
    reaction_events: tuple[str, ...]
    trust_delta: dict[str, int] = field(default_factory=dict)  # 작성자 id → 신뢰도 변화


@dataclass
class RuleState:
    """세션마다 하나. 서버 전용."""

    late_entrants: set[str] = field(default_factory=set)
    violations: list[Violation] = field(default_factory=list)
    night_counts: dict[str, int] = field(default_factory=dict)
    letter_corruption: int = 0
    forced_disconnect: bool = False
    r1_flagged: bool = False
    pending_greetings: set[str] = field(default_factory=set)  # 인사를 기다리는 입장자 (r7)
    starred: set[str] = field(default_factory=set)  # ★ 대화명을 쓰는 NPC
    player_starred: bool = False
    r9_star_flagged: bool = False
    phantom_active: bool = False

    def start_night(self) -> None:
        """밤이 바뀌면 02:22 이후 입장자는 모두 나간 것으로 본다. 벌칙 카운트는 밤마다 따로."""
        self.late_entrants.clear()
        self.pending_greetings.clear()
        self.forced_disconnect = False

    @property
    def counted_total(self) -> int:
        return sum(1 for v in self.violations if v.counted)


# ----------------------------------------------------------------------------- 엔진


# 낱말이기도 한 이름. '로그 지우셨죠', '하나도 없어'는 본명을 말한 것이 아니다. 자기소개일 때만 센다
_WORD_NAMES = frozenset(
    "하나 하늘 보라 나라 미소 이슬 가을 여름 겨울 사랑 우리 유리 나리 진주 수지 지우 진실 소리 보배 바다 "
    "구름 은하 새벽 아름 보람 슬기 초롱 나래 지원 정원 수정 재수 정수 상수 지수 민주 자유 시원 주연 이지 "
    "세계 정도 정지 기억 이상 사이 이유 주인 장미 진희 다운 다정 한결 영화 주소 유지 소유 인정 진정 고은 "
    "가인 수연 도도 태양 수상 경기 정상 상아 선물 원기 재미 기대 주리 강아 대기 현상 현재 동안 이제".split()
)
_SELF_BEFORE = r"(?:저는|나는|난|전|제가|내가|이름은|이름이|본명은|이름|본명)"
_NAME_BEFORE = r"(?:(?<![가-힣])|(?<=저는)|(?<=나는)|(?<=제가)|(?<=내가)|(?<=이름은)|(?<=이름이)|(?<=본명은))"
_NAME_AFTER = (
    r"(?=이|가|는|은|을|를|야|아(?![가-힣])|라|예|에|입|임|다|도|요"
    r"|씨|형|오빠|누나|언니|님|랑|한테|의|$|[^가-힣])"
)
_SELF_AFTER = r"(?:이라고|라고|이라니|라니|이에요|이예요|예요|에요|입니다|이라|이야)"
_GAP = r"[\W_]*"  # 이름 사이에 끼운 공백·기호·제로폭 문자


def name_forms(real_name: str) -> tuple[str, ...]:
    """r4가 찾는 본명 표기: 성 포함 전체, 그리고 이름만 (한글 세 글자 이상. 네 글자는 두 글자 성으로 본다)."""
    full = squash(real_name)
    forms = [full] if full else []
    if re.fullmatch(r"[가-힣]{3,}", full):
        forms.append(full[1:] if len(full) == 3 else full[2:])
    return tuple(forms)


def says_name(text: str, real_name: str) -> bool:
    """플레이어가 자기 본명을 말했나. 세 글자 이상인 전체 이름은 어디에 있든, 짧은 이름은 낱말로 있을 때만."""
    said = nfkc(text).casefold()
    for form in name_forms(real_name):
        if not re.fullmatch(r"[가-힣]+", form):  # 'kim'은 낱말로만 ('kimchi'는 아니다)
            if re.search(rf"(?<![a-z0-9]){_GAP.join(map(re.escape, form))}(?![a-z0-9])", said):
                return True
            continue
        if len(form) >= 3:
            if form in squash(text):
                return True
            continue
        name = _GAP.join(form)
        if form in _WORD_NAMES:
            if squash(text) == form or re.search(
                rf"{_SELF_BEFORE}\s*{name}(?=$|[^가-힣]|{_SELF_AFTER})|(?<![가-힣]){name}{_SELF_AFTER}", said
            ):
                return True
        elif re.search(rf"{_NAME_BEFORE}{name}{_NAME_AFTER}", said):
            return True
    return False


class RuleEngine:
    def __init__(self, content: ContentBundle) -> None:
        self._content = content
        self._rules = {r.id: r for r in content.rules.rules}
        self._versions = {v.id: v for v in content.rules.versions}
        self._penalties = sorted(content.difficulty.penalties, key=lambda p: p.on_violation_in_night)
        self._excluded = set(content.difficulty.excluded_from_count)

    # ------------------------------------------------------------------ 어떤 규칙이 지금 유효한가

    def active_rules(self, letters: list[str]) -> set[str]:
        """가장 최근에 받은 편지 버전에 있는 규칙. 편지를 아직 못 받았으면 없다."""
        for vid in reversed(letters):
            if vid in self._versions:
                return set(self._versions[vid].rules) & set(IMPLEMENTED)
        return set()

    # ------------------------------------------------------------------ 판정 (상태를 바꾸지 않는다)

    def check(
        self,
        state: RuleState,
        obs: Observation,
        *,
        letters: list[str],
        real_name: str | None,
    ) -> list[str]:
        """이 행동이 어기게 되는 규칙 id. 이야기 모드의 사전 경고에 쓴다."""
        active = self.active_rules(letters)
        hit: list[str] = []
        match obs:
            case LetterSent(total_sent=n):
                if "r1" in active and n > MAX_LETTERS and not state.r1_flagged:
                    hit.append("r1")
            case LetterEdit():
                if "r2" in active:
                    hit.append("r2")
            case GreetingTimeout(handle=h):
                if "r7" in active and h in state.pending_greetings:
                    hit.append("r7")
            case StarTimeout():
                if "r9" in active and not state.player_starred and not state.r9_star_flagged:
                    hit.append("r9")
            case PlayerMessage(channel=ch, text=text, to=to):
                if "r3" in active and state.late_entrants:
                    if ch == "room" or (to is not None and to in state.late_entrants):
                        hit.append("r3")
                if "r4" in active and real_name and says_name(text, real_name):
                    hit.append("r4")
                if "r9" in active and ch == "whisper" and to is not None and to not in state.starred:
                    hit.append("r9")
                if "r11" in active and state.phantom_active:
                    hit.append("r11")
        return hit

    # ------------------------------------------------------------------ 적용

    def observe(
        self,
        state: RuleState,
        obs: Observation,
        *,
        letters: list[str],
        real_name: str | None,
        night: str,
    ) -> list[Violation]:
        """행동 하나를 반영하고, 새로 생긴 위반을 돌려준다."""
        if isinstance(obs, UserJoined):
            if _clock_key(obs.hhmm) >= _clock_key(LATE_ENTRY):
                state.late_entrants.add(obs.handle)
            if obs.in_room:
                state.pending_greetings.add(obs.handle)
            return []
        if isinstance(obs, UserLeft):
            state.late_entrants.discard(obs.handle)
            state.pending_greetings.discard(obs.handle)
            return []
        if isinstance(obs, StarChanged):
            if obs.handle is None:
                state.player_starred = obs.starred
            elif obs.starred:
                state.starred.add(obs.handle)
            else:
                state.starred.discard(obs.handle)
            return []
        if isinstance(obs, PhantomChanged):
            state.phantom_active = obs.active
            return []

        hits = self.check(state, obs, letters=letters, real_name=real_name)
        # 대화방 글은 (r3을 어겼더라도) 인사로 친다. 인사는 한 번이면 모든 입장자에게 유효하다.
        if isinstance(obs, PlayerMessage) and obs.channel == "room":
            state.pending_greetings.clear()
        if isinstance(obs, GreetingTimeout):
            state.pending_greetings.discard(obs.handle)
        if isinstance(obs, StarTimeout) and "r9" in hits:
            state.r9_star_flagged = True
        # 한 행동은 벌칙 한 단계만 올린다 (한 문장이 두 규칙을 어겨도 두 번 벌하지 않는다)
        index = 0
        effects: list[str] = []
        if any(r not in self._excluded for r in hits):
            index = state.night_counts.get(night, 0) + 1
            state.night_counts[night] = index
            penalty = self._penalty_for(index)
            effects = list(penalty.effects) if penalty else []

        out: list[Violation] = []
        penalized = False
        for rule_id in hits:
            counted = rule_id not in self._excluded
            if rule_id == "r1":
                state.r1_flagged = True
            rule = self._rules[rule_id]
            consequences: list[Consequence] = []
            trust: dict[str, int] = {}
            reactions = [rule.reaction.event] if rule.reaction else []
            if counted and not penalized:
                penalized = True
                for effect in effects:
                    if effect in _EFFECT_TO_CONSEQUENCE:
                        c = _EFFECT_TO_CONSEQUENCE[effect]
                        consequences.append(c)
                        if c == "letter_corruption":
                            state.letter_corruption += 1
                        if c == "disconnect":
                            state.forced_disconnect = True
                    elif effect.startswith("trust_minus_") and rule.author:
                        trust[rule.author] = -int(effect.split("_")[2])
            v = Violation(
                rule_id,
                night,
                counted,
                index if counted else 0,
                tuple(consequences),
                tuple(reactions),
                trust,
            )
            state.violations.append(v)
            out.append(v)
        return out

    @staticmethod
    def reaction_events(violations: list[Violation]) -> list[str]:
        """발동할 반응 이벤트. 같은 이벤트는 한 번만."""
        seen: dict[str, None] = {}
        for v in violations:
            for e in v.reaction_events:
                seen.setdefault(e)
        return list(seen)

    def _penalty_for(self, index: int) -> Penalty | None:
        """3회 이상은 가장 높은 단계를 쓴다."""
        chosen = None
        for p in self._penalties:
            if p.on_violation_in_night <= index:
                chosen = p
        return chosen

    # ------------------------------------------------------------------ 엔딩 연동

    def bad_ending(self, state: RuleState, mode: str) -> bool:
        rule = self._content.difficulty.modes[mode].bad_ending
        return rule is not False and state.counted_total >= rule.total_violations_gte

    def warn_before_violation(self, mode: str) -> bool:
        return self._content.difficulty.modes[mode].warn_before_violation
