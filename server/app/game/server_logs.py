"""누리넷 서버 로그 뷰어 (3막). 1997년 12월만 통째로 비어 있다 (act3.yaml dawn_archive.server_gap).

- 판정은 코드. 비어 있는 달을 열면 content의 unlock_when
  (`action: view_server_logs`, `month`)이 맞는 단서를 준다.
- 다른 달의 접속 기록 수는 content에 없어서 달 이름으로 정해지는 고정값을 쓴다 (세션마다 같다).
  보이는 기간·건수·공개 막이 content에 정해지면 아래 상수를 그 값으로 바꾼다.
"""

from __future__ import annotations

import zlib

from app.api.models import ServerLogMonth, ServerLogView, StoryClueStep
from app.content import ContentBundle
from app.game.session import GameSession

ACTION = "view_server_logs"
OPEN_FROM_ACT = 3
FIRST_MONTH = (1997, 1)
LAST_MONTH = (1999, 12)
EMPTY_MONTHS = frozenset({"1997-12"})
_BASE, _SPREAD = 280, 240


def _months() -> list[str]:
    (y, m), out = FIRST_MONTH, []
    while (y, m) <= LAST_MONTH:
        out.append(f"{y:04d}-{m:02d}")
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def connections(month: str) -> int:
    if month in EMPTY_MONTHS:
        return 0
    return _BASE + zlib.crc32(month.encode()) % _SPREAD


def _clues_for(content: ContentBundle, month: str) -> list[str]:
    return [
        clue.id
        for act in content.acts.values()
        for clue in act.clues
        if clue.unlock_when
        and clue.unlock_when.get("action") == ACTION
        and clue.unlock_when.get("month") == month
    ]


def view_server_logs(
    content: ContentBundle, s: GameSession, month: str | None
) -> tuple[ServerLogView | None, list[StoryClueStep]]:
    """3막 전이거나 기간 밖의 달이면 (None, [])."""
    if s.act < OPEN_FROM_ACT:
        return None, []
    months = _months()
    if month is not None and month not in months:
        return None, []
    view = ServerLogView(
        months=[ServerLogMonth(month=m, connections=connections(m)) for m in months], opened=month
    )
    steps: list[StoryClueStep] = []
    if month is not None:
        for clue_id in _clues_for(content, month):
            if clue_id not in s.clues:
                s.clues.add(clue_id)
                steps.append(StoryClueStep(event_id=ACTION, clue_id=clue_id))
    return view, steps
