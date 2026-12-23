"""이용 현황(usage.py)을 읽은 뒤 회원이 "몇 줄 나왔어용?" 하고 묻고, 답한 숫자를 0000이 집계와 견준다.

- 묻는 말과 받는 말은 content/chatter/e_tally.yaml. 내보내는 일은 chatter.py가 한다
- 숫자로 답했을 때만 견준다. 딴 얘기를 하거나 말하기 싫다고 하면 아무도 더 묻지 않는다
- 글을 읽은 뒤에 더 지웠을 수 있다. 읽은 때의 수를 말했으면 거짓말이 아니라 그새 늘어난 것이다(grew)
- 입력 기록을 끈 판에서는 묻지 않는다
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import TYPE_CHECKING

from app.textnorm import is_question, nfkc

if TYPE_CHECKING:
    from app.content.schemas import ChatterThread
    from app.game.session import GameSession

NONE = "erased_none"  # s.counters: 그때 한 줄도 없었으면 1 (입력 기록을 끈 판은 0)
SEEN = "erased_seen"  # s.counters: 이용 현황을 마지막으로 읽었을 때 지운 말의 수
ANSWER_WITHIN = 6  # 물은 뒤 대화가 이만큼 오가기 전의 답만
FRESH_LINES = 6  # 답한 뒤 대화가 이만큼 흐르면 0000도 넘어간다
MAX_LEN = 20

_WORDS = {"한": 1, "두": 2, "세": 3, "네": 4, "다섯": 5, "여섯": 6, "일곱": 7, "여덟": 8, "아홉": 9, "열": 10}
_DIGITS = re.compile(r"(?<![\d:/.])(\d{1,4})(?![\d:/.시분년월일살명원초밤])")
_WORD = re.compile(rf"(?:^|저는|전|저|나는|난|나)({'|'.join(_WORDS)})(?:줄|개)")
_NONE = re.compile(r"^(저는|전|저|나는|난|나)?(하나도|한줄도|한개도)?(없(어|음|는|네|다|습)|안지웠|안지움)")


@dataclass
class Tally:
    """물어본 뒤의 상태. claim은 플레이어가 말한 수."""

    night: str
    asked_at: int  # 물은 직후의 대화 기록 길이
    claim: int | None = None
    claimed_at: int = 0


def claim_of(text: str) -> int | None:
    """몇 줄이라고 했나. 숫자 하나로 분명할 때만."""
    t = re.sub(r"\s+", "", nfkc(text))
    if len(t) > MAX_LEN or is_question(text):
        return None
    if _NONE.search(t):
        return 0
    found = [int(n) for n in _DIGITS.findall(t)] or [_WORDS[w] for w in _WORD.findall(t)]
    return found[0] if len(found) == 1 else None


def can_ask(s: GameSession) -> bool:
    return s.traces.enabled and s.tally is None and SEEN in s.counters


def ask(s: GameSession) -> None:
    s.tally = Tally(s.night, len(s.chat_log))


def hear(s: GameSession, channel: str, text: str) -> None:
    t = s.tally
    if t is None or t.claim is not None or channel != "room" or t.night != s.night:
        return
    if len(s.chat_log) - t.asked_at > ANSWER_WITHIN:
        return
    t.claim = claim_of(text)
    t.claimed_at = len(s.chat_log)


def kind(s: GameSession) -> str | None:
    """zero | honest | grew | under | over. 견줄 것이 없으면 None."""
    t = s.tally
    if t is None or t.claim is None or t.night != s.night or not s.traces.enabled:
        return None
    if len(s.chat_log) - t.claimed_at > FRESH_LINES:
        return None
    seen, now = s.counters.get(SEEN, 0), s.traces.erased
    if t.claim == now:
        return "honest" if now else "zero"
    if seen <= t.claim < now:
        return "grew"
    return "under" if t.claim < now else "over"


def ready(s: GameSession, t: ChatterThread) -> bool:
    if t.asks_erased:
        return can_ask(s)
    return t.tally == kind(s)


def fill(s: GameSession, text: str) -> str:
    return text.replace("{count}", str(s.traces.erased))
