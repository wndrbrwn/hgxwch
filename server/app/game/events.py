"""1막 스크립트 이벤트 실행기 (시계로 발동하는 연출 시퀀스).

content/acts의 이벤트 중 `sequence`가 있고 `when`이 조건으로 풀리는 것을 한 번씩 발동한다.
발동 여부와 효과(편지 지급, 단서, 카운트다운)는 전부 코드 조건으로만 정한다. LLM은 관여하지 않는다.
대사는 content에 적힌 문장 그대로 내보낸다 (npc_scripted).
아직 다루지 않는 것: outcomes(응답 판정), wait_player·mirror_typing의 실제 동작 (연출로만 전달).
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from app.api.models import (
    ClueUnlockedEvent,
    ClueView,
    DirectionEvent,
    NpcMessageEvent,
    SseEvent,
    StatePatchEvent,
    SystemEvent,
)
from app.api.models import SessionStatePatch as Patch
from app.content import ContentBundle
from app.game.session import ChatLine, GameSession

_DIRECTION_STEPS = frozenset(
    {"audio_duck", "audio_release", "fx_ramp", "delay_sec", "mirror_typing", "wait_player"}
)


class _Unsupported(Exception):
    pass


def _key(hhmm: str) -> int:
    h, m = hhmm.split(":")
    minutes = int(h) * 60 + int(m)
    return minutes + 1440 if minutes < 720 else minutes


def _holds(cond: dict[str, Any], s: GameSession, done: set[str]) -> bool:
    now = s.clock.now.strftime("%H:%M")
    for k, v in cond.items():
        if k == "all":
            ok = all(_holds(c, s, done) for c in v)
        elif k == "any":
            ok = any(_holds(c, s, done) for c in v)
        elif k == "not":
            ok = not _holds(v, s, done)
        elif k == "time_gte":
            ok = _key(now) >= _key(v)
        elif k == "time_lte":
            ok = _key(now) <= _key(v)
        elif k == "messages_sent_gte":
            ok = s.messages_sent >= int(v)
        elif k == "event_done":
            ok = v in done
        elif k == "flag":
            ok = v in s.flags
        elif k == "clue":
            ok = v in s.clues
        else:
            raise _Unsupported(k)  # 모르는 조건은 불충족으로 본다
        if not ok:
            return False
    return True


class EventRunner:
    def __init__(self, content: ContentBundle) -> None:
        self._content = content
        self._clues = {c.id: c for a in content.acts.values() for c in a.clues}

    def poll(self, s: GameSession) -> list[SseEvent]:
        """지금 발동해야 할 이벤트를 한 번씩 실행하고 클라이언트로 보낼 이벤트를 돌려준다."""
        act = self._content.acts.get(f"act{s.act}")
        if act is None or not s.connected:
            return []
        out: list[SseEvent] = []
        progressed = True
        while progressed:  # 이벤트 하나가 시계를 옮기면 같은 호출에서 뒤 이벤트도 본다
            progressed = False
            for ev in act.events:
                if ev.id in s.events_done or not ev.sequence or ev.when is None:
                    continue
                try:
                    if not _holds(ev.when, s, s.events_done):
                        continue
                except _Unsupported:
                    continue
                out += self._run(s, ev)
                progressed = True
        return out

    def _run(self, s: GameSession, ev: Any) -> list[SseEvent]:
        s.events_done.add(ev.id)
        out: list[SseEvent] = []
        if ev.force_clock:
            self._force_clock(s, ev.force_clock)
        for step in [*ev.sequence, *ev.after]:
            out += self._step(s, ev.id, step)
        for effect in ev.effects:
            out += self._effect(s, effect)
        out.append(self._patch(s))
        return out

    def _force_clock(self, s: GameSession, hhmm: str) -> None:
        h, m = (int(x) for x in hhmm.split(":"))
        target = s.clock.now.replace(hour=h, minute=m, second=0)
        if h < 12 and s.clock.now.hour >= 12:
            target += timedelta(days=1)
        target = self._clamp(s, target)
        if target > s.clock.now:
            s.clock.set_time(target)

    @staticmethod
    def _clamp(s: GameSession, t: datetime) -> datetime:
        return min(t, s.clock.night.end)

    def _step(self, s: GameSession, event_id: str, step: dict[str, Any]) -> list[SseEvent]:
        (name, arg), *_ = step.items()
        if name == "system_msg":
            return [SystemEvent(text=arg)]
        if name == "npc_scripted":
            handle = self._content.characters[arg["npc"]].handle
            mid = f"{event_id}:{len(s.chat_log)}"
            s.chat_log.append(ChatLine(handle, arg["line"]))
            return [
                NpcMessageEvent(handle=handle, channel="room", message_id=mid, chunk=arg["line"], done=True)
            ]
        if name in _DIRECTION_STEPS:
            payload = arg if isinstance(arg, dict) else {"value": arg}
            return [DirectionEvent(event_id=event_id, step=name, payload=payload)]
        return []

    def _effect(self, s: GameSession, effect: dict[str, Any]) -> list[SseEvent]:
        (name, arg), *_ = effect.items()
        if name == "give_letter":
            if arg not in s.letters:
                s.letters.append(arg)
        elif name == "start_countdown":
            s.clock.start_countdown(int(arg))
        elif name == "set_flag":
            s.flags.add(arg)
        elif name == "unlock_clue":
            return self._unlock(s, arg)
        return []

    def _unlock(self, s: GameSession, clue_id: str) -> list[SseEvent]:
        if clue_id in s.clues:
            return []
        s.clues.add(clue_id)
        c = self._clues[clue_id]
        return [ClueUnlockedEvent(clue=ClueView(id=c.id, name=c.name, description=c.description))]

    @staticmethod
    def _patch(s: GameSession) -> StatePatchEvent:
        return StatePatchEvent(
            patch=Patch(
                game_clock=s.clock.iso(),
                countdown_seconds=s.clock.countdown_seconds(),
                letters=list(s.letters),
            )
        )
