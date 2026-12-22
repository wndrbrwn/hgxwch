"""써 둔 대사 먼저. 플레이어의 말이 주제에 분명히 맞으면 모델을 부르지 않고 정해진 문장으로 답한다.

작은 모델보다 인물답고, 기다림도 없다. 한 문장은 한 판에 한 번만 쓰고, 떨어지면 모델이 이어받는다.
- 막별 주제 대사(content/fallback)를 먼저, 없으면 잡담(content/smalltalk.yaml, 1~3막)을 본다.
- 떠보기, 규칙 작성자, 설명하지 않는 것을 묻는 말에는 쓰지 않는다 (시인처럼 들릴 수 있다).
  모델과 검증기 몫이다.
"""

from __future__ import annotations

from app.ai.attribution import asks_author
from app.ai.confirm import is_confirm_bait, is_unexplained_question
from app.ai.validator import modern_word
from app.content import ContentBundle
from app.content.schemas import Character
from app.game.session import GameSession
from app.game.topics import loose_topics, small_talk

MAX_HEARD = 32  # 긴 말은 주제 하나로 볼 수 없다


def puzzled_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """2000년 이후의 말을 들었을 때의 반응. 모델에게 맡기면 그 낱말을 아는 것처럼 따라 쓴다."""
    word = modern_word(text)
    lines = content.smalltalk.get(npc.id, {}).get("modern", [])
    if word is None or not lines:
        return None
    ready = [line.replace("{word}", word) for line in lines]
    said = [c.text for c in s.chat_log if c.speaker == npc.handle]
    return min(ready, key=said.count)  # 덜 쓴 것부터


def written_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    if len(text) > MAX_HEARD or asks_author(text) or is_confirm_bait(text) or is_unexplained_question(text):
        return None
    pools: list[list[str]] = []
    act = content.fallback.get(f"act{s.act}")
    by_topic = act.by_npc.get(npc.id, {}) if act is not None else {}
    asked = loose_topics(text)
    pools += [lines for topic, lines in by_topic.items() if topic != "default" and topic in asked]
    if s.act < 4:
        mine = content.smalltalk.get(npc.id, {})
        pools += [mine[t] for t in small_talk(text) if t in mine]
    said = [c.text for c in s.chat_log if c.speaker == npc.handle and len(c.text) > 3]
    for lines in pools:
        for line in lines:
            line = line.replace("{handle}", (s.handle or "").replace("★", ""))
            if not any(t in line for t in said):
                return line
    return None
