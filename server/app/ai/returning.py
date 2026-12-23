"""자리를 비웠던 회원이 돌아와서 밀린 물음에 대답한다.

콕 집어 물었는데 '잠깐 자리 비움'만 남으면 그 물음은 영영 묻힌다. 돌아온 뒤에 써 둔 대사로 답한다.
모델은 부르지 않는다. 써 둔 대사가 없으면 조용히 넘어간다.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from typing import cast

from app.ai.humanizer import Humanizer
from app.ai.written import unknown_line, written_line
from app.api.models import Channel, NpcMessageEvent, SseEvent
from app.content import ContentBundle
from app.content.schemas import Character
from app.game.session import ChatLine, GameSession, OwedReply


class Returner:
    def __init__(
        self,
        content: ContentBundle,
        human: Humanizer,
        present: Callable[..., list[Character]],
        busy: Callable[[GameSession], bool],
    ) -> None:
        self._c = content
        self._human = human
        self._present = present
        self._busy = busy

    def tick(self, s: GameSession) -> list[SseEvent]:
        """이벤트 스트림이 돌 때마다 부른다. 한 번에 한 사람만."""
        if not s.human.owed or self._busy(s):
            return []
        for npc_id, owed in list(s.human.owed.items()):
            if owed.night != s.night:
                del s.human.owed[npc_id]
                continue
            if s.human.is_away(npc_id, s.clock.now):
                continue
            del s.human.owed[npc_id]
            npc = next((n for n in self._present(s, lurkers=True) if n.id == npc_id), None)
            if npc is not None and (out := self._answer(s, npc, owed)):
                return out
        return []

    def _answer(self, s: GameSession, npc: Character, owed: OwedReply) -> list[SseEvent]:
        line = written_line(self._c, s, npc, owed.text) or unknown_line(self._c, s, npc, owed.text)
        if line is None:
            return []
        s.human.away_until.pop(npc.id, None)
        channel = cast(Channel, owed.channel)
        date = s.npc_stamps.get(npc.id)
        out: list[SseEvent] = []
        for text in (self._human.persona(npc).back, line):
            s.chat_log.append(ChatLine(npc.handle, text, channel, owed.to))
            s.human.human_chars += len(text)
            out.append(
                NpcMessageEvent(
                    handle=npc.handle,
                    channel=channel,
                    message_id=f"back-{uuid.uuid4().hex[:12]}",
                    chunk=text,
                    done=True,
                    stamp=f"{date} {s.clock.now:%H:%M}" if date else None,
                )
            )
        return out
