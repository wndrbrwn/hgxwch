"""은하수 홈페이지 방명록. 플레이어가 글을 남기면 다음 02:22에 은하수 대화명으로 답글이 달린다.

- 글은 하룻밤에 하나. PII 필터를 통과한 것만 받는다. 받은 글은 이 세션 안에만 있다.
- 답글은 content/config/guestbook.yaml에 써 둔 문장이다. 모델을 부르지 않는다.
- 고치는 말은 typo.py의 표와 아래 _ALSO를 따른다. '몇일'은 어디에도 없으므로 고치지 않는다 (일부러 그렇다).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from html import escape
from typing import TYPE_CHECKING

from app.content.schemas import GuestbookReplies
from app.game import typo
from app.game.traces import PiiFilter
from app.textnorm import nfkc

if TYPE_CHECKING:
    from app.game.session import GameSession

PAGE = "hp_guestbook"
AREA = "homepage_galaxy"
MAX_LEN = 60
SEEN = "guest_replied"  # 플레이어가 본 답글 수 (chatter/f_guestbook.yaml)
_REPLY_AT = time(2, 22)
# 대화방에서는 아는 체하지 않지만 여기서는 고치는 말
_ALSO = (("아니였", "아니었"), ("아니예요", "아니에요"), ("저에요", "저예요"), ("십시요", "십시오"))
_WORD = re.compile(r"[가-힣]+")


@dataclass(frozen=True)
class GuestEntry:
    night: str
    at: datetime
    handle: str
    text: str
    answered: bool = True  # False면 답글이 달리지 않는다

    @property
    def reply_at(self) -> datetime:
        """글을 남긴 뒤 처음 오는 02:22."""
        t = datetime.combine(self.at.date(), _REPLY_AT)
        return t if t > self.at else t + timedelta(days=1)


def sign(s: GameSession, text: str, *, answered: bool = True) -> bool:
    """글을 남긴다. 오늘 이미 남겼거나 남길 수 없는 글이면 False."""
    line = " ".join(nfkc(text).split())
    if not s.connected or s.screen != "homepage" or AREA not in s.areas or not s.handle:
        return False
    if not line or len(line) > MAX_LEN or any(e.night == s.night for e in s.guestbook):
        return False
    if not PiiFilter().check(line, s.real_name).ok:
        return False
    s.guestbook.append(GuestEntry(s.night, s.clock.now, s.handle, line, answered))
    return True


def _topic(word: str) -> str:
    """앞말에 맞춘 은/는."""
    return "은" if (ord(word[-1]) - 0xAC00) % 28 else "는"


def corrected(text: str) -> tuple[str, str] | None:
    """틀린 어절과 바로 쓴 것."""
    hit = typo.find(text) or next(((bad, good) for bad, good in _ALSO if bad in text), None)
    if hit is None:
        return None
    word = next((w for w in _WORD.findall(text) if hit[0] in w), None)
    return (word, word.replace(*hit)) if word else None


def replies(s: GameSession, lines: GuestbookReplies) -> list[str | None]:
    """글마다 달린 답글. 아직이면 None."""
    out: list[str | None] = []
    used = {"fixed": 0, "clean": 0}
    for e in s.guestbook:
        # 정말로 힘들다는 말일 수 있는 글에는 답글을 달지 않는다. 상담 안내만 뜬다 (api/routes.py)
        if s.clock.now < e.reply_at or not e.answered:
            out.append(None)
            continue
        if not s.traces.enabled:
            out.append(lines.unread)
            continue
        fix = corrected(e.text)
        kind, pool = ("fixed", lines.fixed) if fix else ("clean", lines.clean)
        line = pool[min(used[kind], len(pool) - 1)]
        used[kind] += 1
        if fix:
            line = line.format(wrong=fix[0], right=fix[1], topic=_topic(fix[0]))
        out.append(line)
    return out


def _row(handle: str, at: datetime, text: str) -> str:
    return f"<tr><td>{escape(handle)}</td><td>{at:%m/%d}</td><td>{escape(text, quote=False)}</td></tr>\n"


def fill(s: GameSession, lines: GuestbookReplies, html: str) -> str:
    """방명록 첫 쪽에 플레이어의 글과 답글을 새것부터 끼운다."""
    if not s.guestbook:
        return html
    said = replies(s, lines)
    s.counters[SEEN] = sum(r is not None for r in said)
    rows = ""
    for e, reply in reversed(list(zip(s.guestbook, said, strict=True))):
        rows += _row(e.handle, e.at, e.text)
        if reply is not None:
            rows += _row(lines.handle, e.reply_at, f"-> {reply}")
    head, sep, rest = html.partition("</th></tr>\n")
    return head + sep + rows + rest if sep else html
