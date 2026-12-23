"""플레이어가 대화방에서 낸 오타를 회원들이 알아챈다. 고쳐 주던 사람은 지금 없다.

- 분명히 틀린 말만 본다 (띄어쓰기, 통신체 '~당', 'ㅋㅋ'는 오타가 아니다).
- 남기는 것은 아래 표의 틀린 말·맞는 말과 누가 봤는지뿐이다. 플레이어의 문장은 남기지 않는다.
- '몇일'은 표에 넣지 않는다. 누가 그 말을 아는 체하면 그것이 곧 단서가 된다 (content/rules/rules.yaml).
- 입력 기록을 끈 판에서는 보지 않는다. 귓속말의 오타를 대화방에서 꺼내지 않는다.
- 인물의 말버릇이거나 규칙에 섞인 오타('아니였', '십시요')도 넣지 않는다. 역시 단서다.
하는 말은 content/chatter/d_typo.yaml, 내보내는 일은 chatter.py가 한다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from app.textnorm import nfkc

if TYPE_CHECKING:
    from app.content.schemas import ChatterThread
    from app.game.session import GameSession

FRESH_LINES = 6  # 그 뒤로 이만큼 말이 오갔으면 지나간 일이다

# (틀린 말, 맞는 말). 긴 것부터 본다
FIXES: tuple[tuple[str, str], ...] = (
    ("안되요", "안 돼요"),
    ("않되요", "안 돼요"),
    ("않되", "안 돼"),
    ("되요", "돼요"),
    ("않했", "안 했"),
    ("않해", "안 해"),
    ("안돼나", "안 되나"),
    ("되서", "돼서"),
    ("됬", "됐"),
    ("뵈요", "봬요"),
    ("뵜", "뵀"),
    ("금새", "금세"),
    ("어떻해", "어떡해"),
    ("어떡게", "어떻게"),
    ("할께", "할게"),
    ("갈께", "갈게"),
    ("올께", "올게"),
    ("볼께", "볼게"),
    ("줄께", "줄게"),
    ("쓸께", "쓸게"),
    ("놀께", "놀게"),
    ("을께", "을게"),
    ("릴께", "릴게"),
    ("들를께", "들를게"),
    ("할려고", "하려고"),
    ("왠일", "웬일"),
    ("웬지", "왠지"),
    ("오랫만", "오랜만"),
    ("역활", "역할"),
    ("희안", "희한"),
    ("어의없", "어이없"),
    ("어짜피", "어차피"),
    ("설레임", "설렘"),
    ("깨끗히", "깨끗이"),
    ("곰곰히", "곰곰이"),
    ("일일히", "일일이"),
    ("틈틈히", "틈틈이"),
    ("통채로", "통째로"),
    ("건들이지", "건드리지"),
    ("무릎쓰", "무릅쓰"),
    ("서슴치", "서슴지"),
    ("머릿말", "머리말"),
    ("갯수", "개수"),
    ("김치찌게", "김치찌개"),
    ("된장찌게", "된장찌개"),
    ("있읍니다", "있습니다"),
    ("했읍니다", "했습니다"),
)


@dataclass
class Typo:
    """방금 낸 오타 하나."""

    wrong: str
    right: str
    night: str
    said_at: int  # 말할 때의 대화 기록 길이
    events: int = 0  # 말할 때까지 일어난 사건 수. 그 뒤 사건이 있었으면 오타 얘기를 할 때가 아니다
    seen_by: set[str] = field(default_factory=set)  # 그때 방에 있던 NPC id


def find(text: str) -> tuple[str, str] | None:
    t = re.sub(r"\s+", " ", nfkc(text))
    return next(((bad, good) for bad, good in FIXES if bad in t), None)


def notice(s: GameSession, channel: str, seen_by: list[str], text: str) -> None:
    if not s.traces.enabled or s.act >= 4 or channel != "room" or not seen_by:
        return
    hit = find(text)
    if hit is not None:
        s.counters["typos"] = s.counters.get("typos", 0) + 1  # usage.py의 이용 현황
        s.typo = Typo(*hit, s.night, len(s.chat_log), len(s.events_done), set(seen_by))


def ready(s: GameSession, t: ChatterThread) -> bool:
    """지금 이 오타를 두고 말해도 되나. 방금 낸 것을 직접 본 사람만, 하룻밤에 한 번."""
    typo = s.typo
    return (
        typo is not None
        and typo.night == s.night
        and s.night not in s.typo_nights
        and len(s.chat_log) - typo.said_at <= FRESH_LINES
        and len(s.events_done) == typo.events
        and set(t.cast) <= typo.seen_by
    )


def fill(s: GameSession, text: str) -> str:
    if s.typo is None:
        return text
    return text.replace("{wrong}", s.typo.wrong).replace("{right}", s.typo.right)
