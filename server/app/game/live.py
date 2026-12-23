"""실제 플레이 중 규칙 판정 연결. 판정은 전부 RuleEngine(코드)이고 LLM은 관여하지 않는다.

- 입장·퇴장: content presence와 대화방 시스템 문구(*** X 님이 입장하셨습니다 ***)로 추적한다.
  입장은 규칙 3(02:22 이후 입장자)과 규칙 7(인사 제한 시간)의 재료가 된다.
- 플레이어 메시지: 규칙 3·4·9·11.
- 대화명 ★: 규칙 9. v3를 받고 게임 시간 30분 안에 붙이지 않으면 위반.
- 위반하면 벌칙(state), 신뢰도 변화, 반응 이벤트(common.yaml reaction_events), 배드 엔딩 판정까지 처리한다.
"""

from __future__ import annotations

import re
import time
from datetime import datetime, timedelta

from app.api.models import (
    NpcJoinEvent,
    NpcLeaveEvent,
    RuleViolationEvent,
    SessionStatePatch,
    SseEvent,
    StatePatchEvent,
    StorySystemMsgStep,
)
from app.content import ContentBundle
from app.game import recall
from app.game.endings import EndingJudge
from app.game.events import EventRunner
from app.game.letters import returned_letters
from app.game.rules import (
    GreetingTimeout,
    LetterEdit,
    Observation,
    PlayerMessage,
    RuleEngine,
    StarChanged,
    StarTimeout,
    UserJoined,
    UserLeft,
    Violation,
)
from app.game.session import GameSession

_JOIN = re.compile(r"\*\*\*\s*(.+?)\s*님이 입장하셨습니다\s*\*\*\*")
_LEAVE = re.compile(r"\*\*\*\s*(.+?)\s*님이 퇴장하셨습니다\s*\*\*\*")
STAR = "★"
STAR_WINDOW = timedelta(minutes=30)  # rules.yaml r9: v3를 받고 게임 시간 30분


def _key(hhmm: str) -> int:
    h, m = hhmm.split(":")
    minutes = int(h) * 60 + int(m)
    return minutes + 1440 if minutes < 720 else minutes


class LiveRules:
    def __init__(
        self, content: ContentBundle, runner: EventRunner, endings: EndingJudge | None = None
    ) -> None:
        self._c = content
        self._runner = runner
        self._engine = RuleEngine(content)
        self._endings = endings or EndingJudge(content, self._engine)
        # 02:22의 대화명. 그 존재가 없는 작은 콘텐츠(테스트)에서는 비어 있다
        self._entity = {c.handle for c in content.characters.values() if c.id == "entity_222"}
        self._v3_at = next(
            (v.received.at for v in content.rules.versions if v.id == "v3" and v.received.at), None
        )

    # ------------------------------------------------------------------ 입력

    def on_message(self, s: GameSession, channel: str, text: str, to: str | None) -> list[SseEvent]:
        if channel not in ("room", "whisper"):
            return []
        recall.first_word(s, time.monotonic())
        return self._observe(s, PlayerMessage(channel, text, to))  # type: ignore[arg-type]

    def on_letter_edit(self, s: GameSession, kind: str) -> list[SseEvent]:
        """편지·줄 지우기 (규칙 2)."""
        return self._observe(s, LetterEdit(kind))  # type: ignore[arg-type]

    def on_handle(self, s: GameSession, handle: str) -> list[SseEvent]:
        s.rename(handle)
        return [*self._observe(s, StarChanged(None, STAR in handle)), *s.room_patch()]

    def tick(self, s: GameSession, emitted: list[SseEvent] | None = None) -> list[SseEvent]:
        """이벤트 스트림이 돌 때마다. 입장·퇴장, 인사 제한 시간, ★ 제한 시간을 본다."""
        out: list[SseEvent] = []
        if not s.connected or s.ending is not None:
            return out
        out += self._presence(s)
        for ev in emitted or []:
            if isinstance(ev, StorySystemMsgStep):
                if m := _JOIN.search(ev.text):
                    out += self._join(s, m.group(1), announce=False)
                elif m := _LEAVE.search(ev.text):
                    out += self._leave(s, m.group(1), announce=False)
        out += self._greeting_timeouts(s)
        out += self._star_timeout(s)
        if not s.events_running:  # 연출 중에는 끼어들지 않는다
            out += returned_letters(s)
        out += self._runner.due_222(s)
        out += s.room_patch()  # 입장·퇴장, 규칙 11 인원 +1이 바뀌었으면
        return out

    # ------------------------------------------------------------------ 입장·퇴장

    def _expected(self, s: GameSession) -> set[str]:
        act = self._c.acts.get(f"act{s.act}")
        if act is None:
            return set()
        presence = act.presence
        if isinstance(presence, dict):
            presence = presence.get(s.night, [])
        now = _key(s.clock.now.strftime("%H:%M"))
        out: set[str] = set()
        for p in presence:
            if p.join == "never" or now < _key(p.join):
                continue
            if p.leave is not None and now >= _key(p.leave):
                continue
            ch = self._c.characters.get(p.npc)
            if ch is not None:
                out.add(ch.handle)
        return out

    def _presence(self, s: GameSession) -> list[SseEvent]:
        expected = self._expected(s)
        scheduled = s.live.scheduled
        out: list[SseEvent] = []
        for h in sorted(expected - scheduled):
            scheduled.add(h)
            out += self._join(s, h, announce=True)
        for h in sorted(scheduled - expected):
            scheduled.discard(h)
            out += self._leave(s, h, announce=True)
        return out

    def _join(self, s: GameSession, handle: str, *, announce: bool) -> list[SseEvent]:
        if handle in s.live.room:
            return []
        s.live.room.add(handle)
        in_room = s.screen == "chat_room"
        if in_room and handle in self._entity:
            recall.entity_came(s, time.monotonic())
        if in_room:
            s.live.greet_due[handle] = time.monotonic() + self._window(s)
        out: list[SseEvent] = [NpcJoinEvent(handle=handle)] if announce else []
        return out + self._observe(s, UserJoined(handle, s.clock.now.strftime("%H:%M"), in_room))

    def _leave(self, s: GameSession, handle: str, *, announce: bool) -> list[SseEvent]:
        if handle not in s.live.room:
            return []
        s.live.room.discard(handle)
        s.live.greet_due.pop(handle, None)
        if handle in self._entity:
            recall.first_word(s, time.monotonic(), said=False)
        out: list[SseEvent] = [NpcLeaveEvent(handle=handle)] if announce else []
        return out + self._observe(s, UserLeft(handle))

    def _window(self, s: GameSession) -> float:
        return float(self._c.difficulty.modes[s.difficulty].greeting_window_sec)

    def _greeting_timeouts(self, s: GameSession) -> list[SseEvent]:
        out: list[SseEvent] = []
        now = time.monotonic()
        late = False
        for handle, due in list(s.live.greet_due.items()):
            if handle not in s.rule_state.pending_greetings:
                s.live.greet_due.pop(handle, None)  # 그 사이 인사했다
            elif now >= due:
                s.live.greet_due.pop(handle, None)
                if late:  # 같이 들어온 사람들에게 인사를 안 한 것은 한 번 어긴 것이다
                    s.rule_state.pending_greetings.discard(handle)
                    continue
                late = True
                out += self._observe(s, GreetingTimeout(handle))
        return out

    def _star_timeout(self, s: GameSession) -> list[SseEvent]:
        if self._v3_at is None or "v3" not in s.letters or s.rule_state.r9_star_flagged:
            return []
        if s.clock.now < datetime.fromisoformat(self._v3_at) + STAR_WINDOW:
            return []
        if self._speaker_away(s, "ev_react_byeolsatang"):
            return []  # ★을 세는 사람이 방에 없다. 들어오면 그때 본다
        if s.handle and STAR in s.handle:
            s.rule_state.player_starred = True
            return []
        return self._observe(s, StarTimeout())

    def _speaker_away(self, s: GameSession, event_id: str) -> bool:
        """반응할 회원이 방에 없나. 출근중(접속이 끊긴 뒤에도 온다)과 02:22 쪽은 따지지 않는다."""
        if event_id != "ev_react_byeolsatang":
            return False
        return self._c.characters["byeolsatang"].handle not in s.live.room

    # ------------------------------------------------------------------ 판정 결과

    def _observe(self, s: GameSession, obs: Observation) -> list[SseEvent]:
        violations = self._engine.observe(
            s.rule_state, obs, letters=s.letters, real_name=s.real_name, night=s.night
        )
        return self._apply(s, violations) if violations else []

    def _apply(self, s: GameSession, violations: list[Violation]) -> list[SseEvent]:
        out: list[SseEvent] = []
        for v in violations:
            no = int(v.rule_id[1:])
            for c in v.consequences or ("warning",):
                out.append(RuleViolationEvent(rule_no=no, consequence=c))
            for npc_id, delta in v.trust_delta.items():
                ch = self._c.characters.get(npc_id)
                before = s.trust_of(npc_id, ch.trust_initial if ch else 0)
                s.npc_trust[npc_id] = max(0, min(100, before + delta))
        for event_id in RuleEngine.reaction_events(violations):
            if self._speaker_away(s, event_id):
                continue
            out += self._runner.react(s, event_id)
        ending = self._endings.check_bad(s)
        if ending is not None:
            s.connected = False
            s.screen = "ending"
            out.append(
                StatePatchEvent(patch=SessionStatePatch(connected=False, screen="ending", ending=ending))
            )
        elif s.rule_state.forced_disconnect:
            s.rule_state.forced_disconnect = False
            if s.clock.is_last_night:
                # 다음 밤이 없다. 끊어 버리면 엔딩까지 갈 길이 없으므로 집을 나서 PC방으로 간다.
                # 이미 PC방이면 그대로 있는다 (위반은 세어 두었다)
                self._runner.intercept_quit(s)
            else:
                s.connected = False
                out.append(StatePatchEvent(patch=SessionStatePatch(connected=False)))
        return out
