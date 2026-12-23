"""0000이 올린 '이용 현황' 글. 읽을 때마다 플레이어의 실제 숫자를 채운다 (content/bbs/act3/bbs_a3_f_usage.md).

숫자와 대화명만 쓴다. 무엇을 말했고 무엇을 지웠는지는 여기서 보이지 않는다.
입력 기록을 끈 판에서는 입력에서 나온 줄을 '집계 거부'로 적는다.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING

from app.game import tally

if TYPE_CHECKING:
    from app.game.session import GameSession

_REFUSED = "집계 거부"
KEYS = frozenset({"handle", "nights", "said", "erased", "typos", "files", "posts", "wait"})
_SLOT = re.compile(r"\{(\w+)\}")


def has_slots(body: str) -> bool:
    return any(k in KEYS for k in _SLOT.findall(body))


def fill(s: GameSession, body: str) -> str:
    if not has_slots(body):
        return body
    s.counters[tally.SEEN] = s.traces.erased
    on = s.traces.enabled
    s.counters[tally.NONE] = int(on and not s.traces.erased)
    wait = s.waited[max(s.waited)] if s.waited else None  # 오늘 밤 것까지
    values = {
        "handle": (s.handle or "").replace("★", ""),
        "nights": f"{s.night[1:]}일",
        "said": f"{s.messages_sent}줄",
        "erased": f"{s.traces.erased}줄" if on else _REFUSED,
        "typos": f"{s.counters.get('typos', 0)}건" if on else _REFUSED,
        "files": f"{s.counters.get('logs_opened', 0)}건",
        "posts": f"{len(s.read_posts)}건",
        "wait": _REFUSED if not on else "기록 없음" if wait is None or not wait.said else f"{wait.sec}초",
    }
    return _SLOT.sub(lambda m: values.get(m.group(1), m.group()), body)
