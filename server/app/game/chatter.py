"""대화방 수다 (content/chatter/*.yaml). 플레이어가 말하지 않아도 회원들끼리 떠든다.

정해진 문장을 실제 시간 간격으로 한 줄씩 내보낸다. LLM은 쓰지 않고 게임 상태도 바꾸지 않는다.
- 한 번에 한 줄기만, 적힌 순서대로. 나올 사람이 모두 방에 있어야 시작한다
- 플레이어가 말하면 잠깐 멈추고 대답을 먼저 보낸다
- 사건 연출 중이거나 02:22의 아이디가 방에 있으면 아무도 떠들지 않는다
"""

from __future__ import annotations

import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime

from app.api.models import Channel, NpcMessageEvent, NpcTypingEvent, SseEvent
from app.content import ContentBundle
from app.content.schemas import Character, ChatterThread
from app.game import recall, tally, typo
from app.game.events import EventRunner, conditions_hold
from app.game.session import ChatLine, GameSession

PLAYER_HOLD_SEC = 8.0  # 플레이어가 말한 뒤 수다가 쉬는 시간
REPLY_MAX_SEC = 60.0  # 대답 스트림이 끝나지 않아도 이만큼 지나면 다시 떠든다
RESUME_GAP_SEC = 4.0  # 끊겼다가 다시 이어질 때 첫 줄까지
STALE_SEC = 90.0  # 이만큼 멈춰 있던 줄기는 이어 가지 않는다 (화제가 식었다)
THREAD_GAP_SEC = 5.0  # 줄기와 줄기 사이


@dataclass
class ChatterState:
    """세션마다 하나. 시각은 전부 실제 시각(monotonic)."""

    done: set[str] = field(default_factory=set)
    thread: str | None = None
    line: int = 0
    due: float = 0.0
    typing: str | None = None  # 지금 입력 중으로 보낸 대화명
    events_at_start: int = 0
    blocked_since: float | None = None


def _minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    v = int(h) * 60 + int(m)
    return v + 1440 if v < 720 else v


class ChatterPlayer:
    def __init__(
        self,
        content: ContentBundle,
        runner: EventRunner,
        typing_seconds: Callable[[Character, str], float],
        *,
        now: Callable[[], float] = time.monotonic,
    ) -> None:
        self._c = content
        self._runner = runner
        self._typing = typing_seconds
        self._now = now
        self._threads = {t.id: t for t in content.chatter}
        self._hush = {c.handle for c in content.characters.values() if c.id == "entity_222"}

    # ------------------------------------------------------------------ 멈출 때

    def busy(self, s: GameSession) -> bool:
        """지금은 회원이 먼저 말을 꺼낼 때가 아니다 (연출 중, 플레이어가 말하는 중, 02:22)."""
        return self._blocked(s, self._now())

    def _blocked(self, s: GameSession, now: float) -> bool:
        if s.screen != "chat_room" or s.events_running or s.clock.night_over:
            return True
        # 02:22부터 그 아이디가 나갈 때까지. 정적은 연출의 일부다
        if s.live.room & self._hush or self._runner.entity_online(s) and s.scheduled_222:
            return True
        if s.last_said is not None:
            since = now - s.last_said
            last = next(reversed(s.sent_msgs.values()), None)
            replying = last is not None and not last.done and since < REPLY_MAX_SEC
            if since < PLAYER_HOLD_SEC or replying:
                return True
        return False

    def _startable(self, s: GameSession, t: ChatterThread) -> bool:
        if t.id in s.chatter.done or s.night not in t.nights:
            return False
        if t.until and _minutes(f"{s.clock.now:%H:%M}") > _minutes(t.until):
            return False
        if t.recalls is not None and not recall.ready(s, t):
            return False
        if t.typo and not typo.ready(s, t):
            return False
        if (t.asks_erased or t.tally) and not tally.ready(s, t):
            return False
        if t.waited is not None and t.waited != recall.wait_kind(s):
            return False
        if t.again and any(
            d.again and d.lines[0].npc == t.lines[0].npc for d in self._c.chatter if d.id in s.chatter.done
        ):
            return False  # 한 사람이 한 판에 한 번만. 되풀이하면 장난처럼 보인다
        if t.absent == any(self._c.characters[n].handle in s.live.room for n in t.cast):
            return False
        if not t.absent and any(self._c.characters[n].handle not in s.live.room for n in t.cast):
            return False
        if any(s.human.is_away(n, s.clock.now) for n in t.cast):
            return False
        return conditions_hold(t.when, s) if t.when else True

    # ------------------------------------------------------------------ 진행

    def tick(self, s: GameSession) -> list[SseEvent]:
        """이벤트 스트림이 돌 때마다 부른다. 지금 내보낼 이벤트."""
        now = self._now()
        st = s.chatter
        if self._blocked(s, now):
            if st.blocked_since is None:
                st.blocked_since = now
            return self._stop_typing(st)
        if st.blocked_since is not None:
            if st.thread and now - st.blocked_since > STALE_SEC:
                self._finish(st, now)
            st.blocked_since = None
            st.due = max(st.due, now + RESUME_GAP_SEC)
            return []
        if st.thread is None:
            return self._begin(s, now)
        t = self._threads[st.thread]
        gone = not t.absent and any(
            self._c.characters[ln.npc].handle not in s.live.room for ln in t.lines[st.line :]
        )
        late = t.until is not None and _minutes(f"{s.clock.now:%H:%M}") > _minutes(t.until)
        if gone or late or len(s.events_done) != st.events_at_start:
            out = self._stop_typing(st)
            self._finish(st, now)
            return out
        if s.human.is_away(t.lines[st.line].npc, s.clock.now):  # 자리 비운 사람이 돌아올 때까지 기다린다
            return self._stop_typing(st)
        if now < st.due:
            return []
        return self._say(s, t, now)

    def _begin(self, s: GameSession, now: float) -> list[SseEvent]:
        st = s.chatter
        if now < st.due:
            return []
        # 되짚는 말은 나올 때가 짧아서 다른 수다보다 먼저, 그다음은 플레이어가 한 일을 두고 하는 말
        order = sorted(
            self._c.chatter,
            key=lambda t: (
                not (t.again or t.typo or t.tally),
                t.recalls is None and t.waited is None and not t.asks_erased,
            ),
        )
        t = next((t for t in order if self._startable(s, t)), None)
        if t is None:
            return []
        st.thread, st.line, st.events_at_start = t.id, 0, len(s.events_done)
        if t.recalls is not None and not t.again:
            s.recalled[t.recalls] = s.night
        if t.typo:
            s.typo_nights.add(s.night)
        st.due = now + t.lines[0].gap
        return []

    def _say(self, s: GameSession, t: ChatterThread, now: float) -> list[SseEvent]:
        st = s.chatter
        ln = t.lines[st.line]
        npc = self._c.characters[ln.npc]
        text = tally.fill(s, typo.fill(s, recall.fill(s, ln.text)))
        channel: Channel = "whisper" if t.whisper else "room"
        if st.typing is None and not t.absent:  # 먼저 입력 중을 켜고, 타자 시간이 지나면 줄을 보낸다
            st.typing = npc.handle
            st.due = now + self._typing(npc, text)
            return [NpcTypingEvent(handle=npc.handle, typing=True)]
        date = s.npc_stamps.get(npc.id)
        s.chat_log.append(ChatLine(npc.handle, text, channel, s.handle if t.whisper else None))
        s.human.human_chars += len(text)
        out: list[SseEvent] = [
            NpcMessageEvent(
                handle=npc.handle,
                channel=channel,
                message_id=f"ch-{uuid.uuid4().hex[:12]}",
                chunk=text,
                done=True,
                stamp=f"{date} {_clock(s.clock.now)}" if date else None,
            ),
            *self._stop_typing(st),
        ]
        st.line += 1
        if st.line >= len(t.lines):
            self._finish(st, now)
            if t.asks_erased:
                tally.ask(s)
            if t.answer:
                s.awaited = recall.Awaited(npc.id, t.answer, channel, len(s.chat_log))
        else:
            st.due = now + t.lines[st.line].gap
        return out

    @staticmethod
    def _stop_typing(st: ChatterState) -> list[SseEvent]:
        handle, st.typing = st.typing, None
        return [NpcTypingEvent(handle=handle, typing=False)] if handle else []

    @staticmethod
    def _finish(st: ChatterState, now: float) -> None:
        if st.thread:
            st.done.add(st.thread)
        st.thread, st.line, st.typing = None, 0, None
        st.due = now + THREAD_GAP_SEC


def _clock(t: datetime) -> str:
    return f"{t:%H:%M}"
