"""4막 고백에 대한 은하수의 대답. 반전 뒤의 가장 중요한 순간이라 정해진 문장으로만 답한다 (LLM을 쓰지 않는다).

- 수첩 장면(mod_names_seen) 뒤, 은하수가 듣는 자리에서 한 말만.
  갈래(대학생 거짓말, 오타 로그, 1998년 문 앞)마다 한 번.
- 문장은 content/characters/eunhasu.yaml의 lines.confession_*. 용서한다고 하지 않는다.
"""

from __future__ import annotations

from app.content import ContentBundle
from app.game.session import GameSession
from app.game.topics import CONFESSION_ALL, confession_items

LISTENER = "eunhasu"
_ORDER = ("student_lie", "typo_log", "doorstep")  # 한 번에 여럿을 말하면 가장 무거운 것에 대답한다


def confession_answer(
    content: ContentBundle, s: GameSession, channel: str, to: str | None, text: str
) -> list[str]:
    """새로 털어놓은 갈래에 대한 은하수의 대사. 없으면 빈 목록 (평소처럼 대답한다)."""
    npc = content.characters.get(LISTENER)
    if npc is None or not isinstance(npc.lines, dict) or channel != "offline":
        return []
    if "mod_names_seen" not in s.flags or "ev_eunhasu" not in s.events_done:
        return []
    if to is not None and to != npc.handle:
        return []
    fresh = [k for k in _ORDER if k in confession_items(text) and f"heard_{k}" not in s.flags]
    if not fresh:
        return []
    s.flags |= {f"heard_{k}" for k in fresh}
    lines = list(npc.lines.get(f"confession_{fresh[-1]}", []))
    if len(s.confession_items) >= CONFESSION_ALL and "heard_all" not in s.flags:
        s.flags.add("heard_all")
        lines += npc.lines.get("confession_all", [])
    return lines
