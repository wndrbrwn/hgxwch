"""플레이어 흔적 시스템 (architecture 5.9).

지운 문장과 말투는 세션 안에서만 쓴다. 화면으로 되돌리는 문장은 반드시 PiiFilter를 거친다.
판정은 전부 코드(정규식·사전)다. LLM을 쓰지 않는다.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass, field

MIN_DELETED_LEN = 2
MAX_KEPT = 50  # 세션당 보관하는 지운 문장 수 상한

# 구분자(공백, 점, 하이픈, 쉼표)를 사이에 끼운 숫자 나열도 잡기 위해 숫자만 따로 추출해 길이를 본다.
_PHONE = re.compile(r"(?<!\d)0\d{1,2}[\s.\-)_]*\d{3,4}[\s.\-_]*\d{4}(?!\d)")
_RRN = re.compile(r"(?<!\d)\d{6}[\s\-_.]*[1-8]\d{6}(?!\d)")
_RRN_BACK = re.compile(r"(주민|뒷자리|뒷번호)\D{0,10}(?<!\d)[1-8]\d{6}(?!\d)")  # 주민번호 뒷자리만
_EMAIL = re.compile(r"[\w.+\-]+\s*@\s*[\w\-]+(\s*\.\s*[\w\-]+)+")
_EMAIL_AT = re.compile(
    r"([\w.\-]+\s*(골뱅이|앳)\s*[\w.\-]+)|([\w.\-]+\s+at\s+[\w\-]+\s+(dot|점)\s+\w+)", re.I
)
_ADDRESS = re.compile(
    r"([가-힣]+(시|도)\s*[가-힣]+(구|군|시)\s*[가-힣0-9]*(동|읍|면|로|길))"
    r"|([가-힣0-9]+(로|길)\s*\d+(-\d+)?\s*(번지|호)?)"
    r"|([가-힣]+동\s*(산\s*)?\d+(-\d+)?\s*(번지|호))"
    r"|(\d+동\s*\d+호)"
)
_URL = re.compile(r"(https?://|www\.)\S+", re.I)
_LONG_DIGITS = 9  # 구분자를 빼고 숫자가 이만큼 이어지면 번호로 본다
_DIGIT_RUN = re.compile(r"\d[\d\s\-_./,()]*\d")  # 숫자와 구분자만으로 이어진 덩어리 ('1999년 12월'은 끊긴다)

# 욕설·혐오 표현. 초성·변형까지 넓게 잡는다 (과차단은 괜찮고 미차단은 안 된다).
_PROFANITY = (
    "씨발",
    "시발",
    "씨팔",
    "시팔",
    "ㅅㅂ",
    "ㅆㅂ",
    "병신",
    "ㅂㅅ",
    "ㅈㄹ",
    "지랄",
    "존나",
    "ㅈㄴ",
    "개새끼",
    "새끼",
    "썅",
    "씹",
    "좆",
    "조까",
    "꺼져",
    "닥쳐",
    "죽어",
    "죽여",
    "뒤져",
    "엿먹",
    "미친놈",
    "미친년",
    "또라이",
    "걸레",
    "창녀",
    "한남",
    "김치녀",
    "된장녀",
    "맘충",
    "틀딱",
    "장애인",
    "장애새",
    "호모",
    "레즈",
    "짱깨",
    "쪽바리",
    "깜둥",
    "니미",
    "느금",
    "애미",
    "에미",
    "fuck",
    "shit",
    "bitch",
    "nigger",
    "faggot",
)
# 한글로 읽은 숫자 (공일공 일이삼사). 세 글자 이상 이어질 때만 숫자로 바꾼다 (과차단 쪽)
_KO_DIGIT = {
    "공": "0",
    "영": "0",
    "빵": "0",
    "일": "1",
    "이": "2",
    "삼": "3",
    "사": "4",
    "오": "5",
    "육": "6",
    "륙": "6",
    "칠": "7",
    "팔": "8",
    "구": "9",
}
_KO_DIGIT_RUN = re.compile(f"[{''.join(_KO_DIGIT)}]{{3,}}")
_ZERO_WIDTH = re.compile(r"[\u200b-\u200f\u2060\ufeff]")
_SEP = re.compile(r"[\s.\-_,~*^'\"`!?]+")


def _nfkc(text: str) -> str:
    """전각·호환 문자를 보통 문자로. 한글 호환 자모(ㅅㅂ)는 NFKC가 조합용 자모로 바꿔 버리므로 그대로 둔다."""
    return "".join(c if "\u3130" <= c <= "\u318f" else unicodedata.normalize("NFKC", c) for c in text)


def _fold(text: str) -> str:
    return _SEP.sub("", _ZERO_WIDTH.sub("", text)).lower()


@dataclass(frozen=True)
class PiiVerdict:
    ok: bool
    reason: str = ""


class PiiFilter:
    """되돌려 써도 되는 문장인지 판정한다. 실명은 플레이어가 입력한 본명만 허용."""

    def check(self, text: str, own_name: str | None = None) -> PiiVerdict:
        t = _ZERO_WIDTH.sub("", text)
        if not t.strip():
            return PiiVerdict(False, "empty")
        t = self._strip_own_name(t, own_name)
        # 전각 숫자·기호(０１０－, ＠)는 반각으로, 한글로 읽은 숫자는 숫자로 바꿔 본다
        t = _nfkc(t)
        t = _KO_DIGIT_RUN.sub(lambda m: "".join(_KO_DIGIT[c] for c in m.group()), t)
        if _URL.search(t):
            return PiiVerdict(False, "url")
        if _EMAIL.search(t) or _EMAIL_AT.search(t):
            return PiiVerdict(False, "email")
        if _RRN.search(t) or _RRN_BACK.search(t):
            return PiiVerdict(False, "rrn")
        if _PHONE.search(t):
            return PiiVerdict(False, "phone")
        if any(len(re.sub(r"\D", "", run)) >= _LONG_DIGITS for run in _DIGIT_RUN.findall(t)):
            return PiiVerdict(False, "long_digits")
        if _ADDRESS.search(t):
            return PiiVerdict(False, "address")
        folded = _fold(t)
        for bad in _PROFANITY:
            if bad in folded:
                return PiiVerdict(False, "profanity")
        return PiiVerdict(True)

    @staticmethod
    def _strip_own_name(text: str, own_name: str | None) -> str:
        # 본명은 본인이 입력한 것만 허용하므로 검사 전에 가린다 (본명이 주소·욕설 패턴에 걸리지 않게)
        # 숫자·@가 섞인 '본명'은 이름이 아니다. 가리면 번호 일부가 사라져 검사를 빠져나간다
        if own_name and len(own_name) >= 2 and not re.search(r"[\d@＠]", _nfkc(own_name)):
            return text.replace(own_name, "○")
        return text

    def safe(self, text: str, own_name: str | None = None) -> str | None:
        return text if self.check(text, own_name).ok else None


@dataclass(frozen=True)
class DeletedSentence:
    text: str
    night: str
    act: int
    order: int  # 지운 순서 (시간순 정렬용)


@dataclass
class PlayerTraces:
    """세션 하나의 흔적. 세션이 사라지면 같이 사라진다."""

    enabled: bool = True
    deleted: list[DeletedSentence] = field(default_factory=list)
    hesitation_ms: int | None = None  # 은하수 앞에서 망설인 시간 (최댓값)
    chars_per_sec: float | None = None  # 타자 속도 (이동 평균)
    _counter: int = 0

    def record(
        self,
        night: str,
        act: int,
        deleted_text: str | None = None,
        hesitation_ms: int | None = None,
        chars_per_sec: float | None = None,
    ) -> bool:
        """흔적을 저장한다. 끈 세션이면 아무것도 저장하지 않는다."""
        if not self.enabled:
            return False
        stored = False
        if deleted_text is not None:
            text = deleted_text.strip()
            if len(text) >= MIN_DELETED_LEN and not (self.deleted and self.deleted[-1].text == text):
                self._counter += 1
                self.deleted.append(DeletedSentence(text, night, act, self._counter))
                del self.deleted[:-MAX_KEPT]
                stored = True
        if hesitation_ms is not None:
            self.hesitation_ms = max(self.hesitation_ms or 0, hesitation_ms)
            stored = True
        if chars_per_sec:
            old = self.chars_per_sec
            self.chars_per_sec = chars_per_sec if old is None else round(old * 0.7 + chars_per_sec * 0.3, 2)
            stored = True
        return stored


# 은하수·대학생 관련 키워드. 가중치 선택에 쓴다 (content/acts/common.yaml player_traces)
DEFAULT_KEYWORDS = (
    "은하수",
    "02:22",
    "222",
    "상우",
    "대학생",
    "학교",
    "과제",
    "휴학",
    "새벽",
    "편지",
    "규칙",
)


class TraceSelector:
    """흔적을 쓰는 자리별 선택 기준. 모두 PII 필터를 통과한 것만 돌려준다."""

    def __init__(self, pii: PiiFilter | None = None, keywords: Iterable[str] = DEFAULT_KEYWORDS) -> None:
        self.pii = pii or PiiFilter()
        self.keywords = tuple(keywords)

    def _usable(
        self, traces: PlayerTraces, own_name: str | None, acts: tuple[int, ...] | None = None
    ) -> list[DeletedSentence]:
        if not traces.enabled:
            return []
        return [
            d
            for d in traces.deleted
            if (acts is None or d.act in acts) and self.pii.check(d.text, own_name).ok
        ]

    def _score(self, d: DeletedSentence) -> tuple[int, int, int]:
        return (sum(k in d.text for k in self.keywords), len(d.text), d.order)

    def latest(self, traces: PlayerTraces, own_name: str | None = None) -> str | None:
        """ev_react_phantom: 가장 최근 지운 문장."""
        usable = self._usable(traces, own_name)
        return usable[-1].text if usable else None

    def for_rule10(self, traces: PlayerTraces, own_name: str | None = None) -> str | None:
        """r10 (3막): 1~2막 지운 문장 중 은하수 관련 우선, 없으면 가장 긴 것."""
        usable = self._usable(traces, own_name, acts=(1, 2))
        if not usable:
            return None
        related = [d for d in usable if any(k in d.text for k in self.keywords[:3])]
        pool = related or usable
        return max(pool, key=lambda d: (len(d.text), d.order)).text

    def midnight_echo(self, traces: PlayerTraces, own_name: str | None = None) -> list[str]:
        """4막 자정 에코: 이번 주 지운 문장 전부, 시간순."""
        return [d.text for d in sorted(self._usable(traces, own_name), key=lambda d: d.order)]

    def pcbang_monitors(self, traces: PlayerTraces, own_name: str | None = None, n: int = 3) -> list[str]:
        """4막 PC방 모니터: 가장 부끄러운 것 n개 (키워드 가중치 우선)."""
        usable = self._usable(traces, own_name)
        top = sorted(usable, key=self._score, reverse=True)[:n]
        return [d.text for d in top]


_ENDINGS = ("ㅋㅋ", "ㅎㅎ", "ㅠㅠ", "ㅜㅜ", "ㅇㅇ", "...", "~", "ㅋ", "ㅎ")
_TYPO_FIXES = {"되요": "돼요", "몇일": "며칠", "안되": "안 돼", "왠지": "웬지"}


def style_mimic(
    messages: Iterable[str], own_name: str | None = None, pii: PiiFilter | None = None
) -> str | None:
    """지운 문장이 없을 때 쓰는 대체 문장. 플레이어 말투(말끝 기호, 웃음, 자주 쓰는 짧은 말)를 본뜬다.

    플레이어 문장을 그대로 복사하지 않고, 습관만 뽑아 짧은 말을 새로 짠다. 결과는 PII 필터를 통과해야 한다.
    """
    pii = pii or PiiFilter()
    msgs = [m.strip() for m in messages if m and m.strip()]
    if not msgs:
        return None
    ender = ""
    counts = {e: sum(m.endswith(e) or e in m[-4:] for m in msgs) for e in _ENDINGS}
    best = max(counts, key=lambda e: counts[e])
    if counts[best] > 0:
        ender = best
    polite = sum(m.rstrip("ㅋㅎㅠㅜ.~ ").endswith(("요", "니다", "세요")) for m in msgs) * 2 >= len(msgs)
    # 자주 쓰는 오타 습관이 있으면 그대로 따라 한다
    typo = next((bad for bad in _TYPO_FIXES if any(bad in m for m in msgs)), None)
    base = "그냥 갈까요" if polite else "그냥 갈까"
    if typo == "되요":
        base = "이래도 되요"
    elif typo == "몇일":
        base = "몇일 걸리지"
    out = f"{base}{ender}".strip()
    return out if pii.check(out, own_name).ok else None


def echo_text(
    selector: TraceSelector,
    traces: PlayerTraces,
    kind: str,
    own_name: str | None,
    messages: Iterable[str],
) -> str | None:
    """echo_player 단계에 넣을 문장 하나. 지운 문장이 없거나 흔적을 껐으면 style_mimic으로 대신한다.

    kind: latest(ev_react_phantom) | rule10 | 그 외는 가장 부끄러운 것 하나.
    """
    pick: str | None
    if kind == "latest":
        pick = selector.latest(traces, own_name)
    elif kind == "rule10":
        pick = selector.for_rule10(traces, own_name)
    else:
        top = selector.pcbang_monitors(traces, own_name, 1)
        pick = top[0] if top else None
    return pick or style_mimic(messages, own_name, selector.pii)
