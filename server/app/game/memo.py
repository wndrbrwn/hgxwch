"""모니터 옆 할 일 종이 (content/config/memo.yaml → SessionState.memo).

"지금 뭘 하면 되지"를 주인공이 자기 말로 적어 둔 것이다. 전부 코드 조건이고 게임 상태를 바꾸지 않는다.
세션에 따로 저장하지 않고 그때그때 상태에서 계산한다 (이어하기·되돌리기에도 어긋나지 않게).
"""

from __future__ import annotations

from app.api.models import MemoItem
from app.content import ContentBundle
from app.game.events import conditions_hold
from app.game.session import GameSession


def memo_view(content: ContentBundle, s: GameSession) -> list[MemoItem]:
    if s.screen == "member_check" or s.ending is not None:
        return []
    rules = {r for v in content.rules.versions if v.id in s.letters for r in v.rules}
    counts = {"notes": s.notes_named, "rules": len(rules)}
    return [
        MemoItem(
            id=m.id,
            text=m.text.format(**counts),
            done=m.done_when is not None and conditions_hold(m.done_when, s),
        )
        for m in content.memo
        if s.night in m.nights
        and (m.when is None or conditions_hold(m.when, s))
        and not (m.gone_when is not None and conditions_hold(m.gone_when, s))
    ]
