"""버릇 단서(c_tell_*) 해금 (architecture 5.3.1).

"양쪽을 모두 본 뒤 + 노트에 맞게 적거나 NPC에게 짚었을 때" 풀린다. 전부 코드 조건이다.
- 본 것 추적: `GameSession.seen`에 `letter:r3`, `post:<id>`, `log:<id>`, `chat:<id>` 토큰을 쌓는다.
- 해금 조건(unlock_when)은 content의 tell_clues에서 읽는다. 여기서 평가하는 키는
  all/any, rule_note_author, rule_note_mark_unknown, topic_asked뿐이다. 모르는 키는 충족으로 치지 않는다.
- 규칙 노트의 정답(실제 작성자)은 content(rules.yaml author)가 정한다. LLM 출력은 여기에 닿지 않는다.
"""

from __future__ import annotations

import re
from typing import Any

from app.content import ContentBundle
from app.game.session import GameSession


def see_letter(s: GameSession, content: ContentBundle, version_id: str) -> None:
    """편지 버전을 열어 보면 그 버전에 적힌 규칙을 모두 본 것으로 친다."""
    for v in content.rules.versions:
        if v.id == version_id:
            s.seen.update(f"letter:{r}" for r in v.rules)


def see_post(s: GameSession, post_id: str) -> None:
    s.seen.add(f"post:{post_id}")


def see_log(s: GameSession, log_id: str) -> None:
    s.seen.add(f"log:{log_id}")


_PRECISE = re.compile(r"\d{1,2}\s*시\s*\d{1,2}\s*분")
DAWN_TIME = "chat:dawn3am_time"  # 새벽세시가 분 단위로 시각을 말한 줄을 들었다


def _hear_dawn_time(s: GameSession, dawn_handle: str) -> None:
    if DAWN_TIME not in s.seen and any(
        c.speaker == dawn_handle and _PRECISE.search(c.text) for c in s.chat_log
    ):
        s.seen.add(DAWN_TIME)


def record_topic(s: GameSession, npc: str, topic: str) -> None:
    """플레이어가 NPC에게 이 주제를 짚었다 (주제 판정은 호출 쪽 코드가 한다)."""
    s.topics_asked.add((npc, topic))


class TellUnlocker:
    def __init__(self, content: ContentBundle) -> None:
        self._c = content
        self._author = {r.id: r.author for r in content.rules.rules if r.author}
        # 스크립트 전용 존재(entity_222)는 은하수의 대화명을 같이 쓴다. 작성자 추측은 사람에게만 맞춘다
        self._handle_to_npc = {
            n.handle: i for i, n in content.characters.items() if n.controlled_by != "script"
        }

    def sync(self, s: GameSession) -> list[str]:
        """새로 풀린 버릇 단서 id를 세션에 넣고 돌려준다."""
        if (dawn := self._c.characters.get("dawn3am")) is not None:
            _hear_dawn_time(s, dawn.handle)
        got: list[str] = []
        for tc in self._c.common.tell_clues:
            if tc.id in s.clues or tc.unlock_when is None:
                continue
            if not all(tok in s.seen for tok in tc.requires_seen):
                continue
            if self._met(tc.unlock_when, s):
                s.clues.add(tc.id)
                got.append(tc.id)
        return got

    # ------------------------------------------------------------------

    def _met(self, cond: dict[str, Any], s: GameSession) -> bool:
        for key, value in cond.items():
            if key == "all":
                ok = all(self._met(c, s) for c in value)
            elif key == "any":
                ok = any(self._met(c, s) for c in value)
            elif key == "rule_note_author":
                ok = self._note_author(s, value["rule"], value["author"])
            elif key == "rule_note_mark_unknown":
                rules = [value] if isinstance(value, str) else list(value)
                ok = all(self._marked_unknown(s, r) for r in rules)
            elif key == "topic_asked":
                npc, topic = value["npc"], value["topic"]
                ok = any(t == topic and (npc == "any" or n == npc) for n, t in s.topics_asked)
            else:
                ok = False  # 모르는 키는 열지 않는다
            if not ok:
                return False
        return True

    def _note_author(self, s: GameSession, rule_id: str, npc_id: str) -> bool:
        """노트의 작성자 추측이 맞다. 규칙의 실제 작성자와도 같아야 한다."""
        entry = s.rule_notes.get(_no(rule_id))
        if entry is None or entry.author_guess is None or self._author.get(rule_id) != npc_id:
            return False
        return self._handle_to_npc.get(entry.author_guess) == npc_id

    @staticmethod
    def _marked_unknown(s: GameSession, rule_id: str) -> bool:
        """플레이어가 그 규칙을 직접 '모름'으로 적었다 (기본값 모름과 구별하려고 항목이 있어야 한다)."""
        entry = s.rule_notes.get(_no(rule_id))
        return entry is not None and entry.status == "unknown" and entry.author_guess in (None, "none")


def _no(rule_id: str) -> int:
    return int(rule_id.removeprefix("r"))
