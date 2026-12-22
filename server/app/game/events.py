"""1막 스크립트 이벤트 실행기 (시계로 발동하는 연출 시퀀스).

content/acts의 이벤트 중 `sequence`가 있고 `when`이 조건으로 풀리는 것을 한 번씩 발동한다.
발동 여부와 효과(편지 지급, 단서, 카운트다운)는 전부 코드 조건으로만 정한다. LLM은 관여하지 않는다.
대사는 content에 적힌 문장 그대로 내보낸다 (npc_scripted).
아직 다루지 않는 것: outcomes(응답 판정), wait_player·mirror_typing의 실제 동작 (연출로만 전달).
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from app.api.models import SessionStatePatch as Patch
from app.api.models import (
    SseEvent,
    StatePatchEvent,
    StoryAudioDuckStep,
    StoryAudioReleaseStep,
    StoryChatStep,
    StoryChoiceOption,
    StoryChoiceStep,
    StoryClockStep,
    StoryClueStep,
    StoryEchoPlayerStep,
    StoryFxRampStep,
    StoryInputPrefillStep,
    StoryLaptopClockStep,
    StoryLaptopScreenStep,
    StoryLetterStep,
    StoryLightsOffStep,
    StoryListRevealStep,
    StoryMirrorTypingStep,
    StoryMonologueStep,
    StoryNarrationStep,
    StoryNoteFromStep,
    StoryOffscreenVoiceStep,
    StoryPlayAudioStep,
    StoryRoomVhsFocusStep,
    StoryScreenInsertStep,
    StoryScreenStep,
    StorySfxStep,
    StorySlowTurnStep,
    StorySystemMsgStep,
    StoryTextInsertStep,
    StoryTypingStep,
    StoryVhsStillStep,
)
from app.content import ContentBundle
from app.game.session import ChatLine, GameSession
from app.game.traces import PiiFilter, TraceSelector, echo_text


class _Unsupported(Exception):
    pass


def _key(hhmm: str) -> int:
    h, m = hhmm.split(":")
    minutes = int(h) * 60 + int(m)
    return minutes + 1440 if minutes < 720 else minutes


_OUTCOMES = "__outcomes__"  # 연출 중 결과 판정 자리 (sequence 끝, after 앞)

# 플레이어 행동 조건의 세부 키 (`when: {on: player_action, action: zoom, target: ..., region: ...}`)
_ACTION_KEYS = ("action", "target", "region", "command")


def _holds(cond: dict[str, Any], s: GameSession, done: set[str], act: dict[str, str] | None = None) -> bool:
    """조건 평가. act는 지금 막 일어난 플레이어 행동 (없으면 행동 조건은 거짓)."""
    now = s.clock.now.strftime("%H:%M")
    for k, v in cond.items():
        if k == "all":
            ok = all(_holds(c, s, done, act) for c in v)
        elif k == "any":
            ok = any(_holds(c, s, done, act) for c in v)
        elif k == "not":
            ok = not _holds(v, s, done, act)
        elif k == "on":
            ok = act is not None and act.get("on") == v
        elif k in _ACTION_KEYS:
            ok = act is not None and act.get(k) == str(v)
        elif k == "time_gte":
            ok = _key(now) >= _key(v)
        elif k == "time_lte":
            ok = _key(now) <= _key(v)
        elif k == "messages_sent_gte":
            ok = s.messages_sent >= int(v)
        elif k == "event_done":
            ok = v in done
        elif k == "after":
            ok = v in done
        elif k == "trust_gte":
            ok = s.trust_of(v["npc"], None) >= int(v["value"])
        elif k == "topic_asked":
            ok = (v["npc"], v["topic"]) in s.topics_asked
        elif k == "topic_said":
            ok = (v["to"], v["topic"]) in s.topics_asked
        elif k == "flag":
            ok = v in s.flags
        elif k == "clue":
            ok = v in s.clues
        elif k == "read_post":
            ok = v in s.read_posts
        elif k == "counter_gte":
            ok = all(s.counters.get(name, 0) >= int(n) for name, n in v.items())
        else:
            raise _Unsupported(k)  # 모르는 조건은 불충족으로 본다
        if not ok:
            return False
    return True


def conditions_hold(cond: dict[str, Any], s: GameSession) -> bool:
    """세션 상태만으로 보는 조건 (행동 조건은 거짓, 모르는 조건은 불충족)."""
    try:
        return _holds(cond, s, s.events_done)
    except _Unsupported:
        return False


def _mentions_on(cond: Any) -> bool:
    if isinstance(cond, dict):
        return "on" in cond or any(_mentions_on(v) for v in cond.values())
    if isinstance(cond, list):
        return any(_mentions_on(c) for c in cond)
    return False


@dataclass
class Playback:
    """진행 중인 이벤트 연출. 단계는 하나씩 꺼내 보내고, 기다림 단계에서 멈춘다."""

    event_id: str
    steps: list[dict[str, Any]]
    effects: list[dict[str, Any]]
    hold_until: datetime | None = None
    wait_sent_from: int | None = None  # wait_player를 시작할 때의 발화 수
    outcomes: list[Any] = field(default_factory=list)
    # 결과 판정용 시작 시점 기록: 발화 수, 위반 수, 대화방에 있었는가
    sent_at_start: int = 0
    violations_at_start: int = 0
    in_room_at_start: bool = True


class EventRunner:
    def __init__(self, content: ContentBundle) -> None:
        self._content = content
        self._selector = TraceSelector(PiiFilter())
        self._reactions = {r.id: r for r in content.common.reaction_events}
        self._endings: Any = None

    # ------------------------------------------------------------------ 규칙 위반 반응

    def react(self, s: GameSession, event_id: str) -> list[SseEvent]:
        """규칙 위반 반응 이벤트 (common.yaml reaction_events). 위반할 때마다 다시 나온다. 단서는 한 번만."""
        ev = self._reactions.get(event_id)
        if ev is None:
            return []
        out: list[SseEvent] = []
        for step in self._expand(s, list(ev.sequence)):
            (name, arg), *_ = step.items()
            if name == "npc_scripted":
                out += self._scripted(s, event_id, arg, ev.channel)
            elif name == "schedule":
                if arg.get("at") == "next_222" and arg["event"] not in s.scheduled_222:
                    s.scheduled_222.append(arg["event"])
            else:
                out += self._step(s, event_id, step)
        for effect in ev.effects:
            out += self._effect(s, event_id, effect)
        return out

    def due_222(self, s: GameSession) -> list[SseEvent]:
        """02:22 존재가 들어와 있으면 미뤄 둔 반응을 내보낸다."""
        if not s.scheduled_222 or not self.entity_online(s):
            return []
        out: list[SseEvent] = []
        for event_id in s.scheduled_222:
            out += self.react(s, event_id)
        s.scheduled_222.clear()
        return out

    def _expand(self, s: GameSession, steps: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """if/then/else를 펼친다. 아는 조건은 entity_online뿐이다."""
        out: list[dict[str, Any]] = []
        for step in steps:
            if "if" in step:
                cond = step["if"] or {}
                ok = all(k == "entity_online" and self.entity_online(s) == bool(v) for k, v in cond.items())
                out += self._expand(s, list(step.get("then" if ok else "else", [])))
            else:
                out.append(step)
        return out

    def entity_online(self, s: GameSession) -> bool:
        """02:22 이후이고 이번 막의 02:22 이벤트가 이미 일어났다."""
        act = self._content.acts.get(f"act{s.act}")
        if act is None or _key(s.clock.now.strftime("%H:%M")) < _key("02:22"):
            return False
        return any(
            e.id.startswith("ev_222") and e.id in s.events_done and (not e.night or e.night == s.night)
            for e in act.events
        )

    def _scripted(
        self, s: GameSession, event_id: str, arg: dict[str, Any], channel: str | None
    ) -> list[SseEvent]:
        npc = self._content.characters[arg["npc"]]
        line = arg.get("line")
        if line is None and arg.get("pick_from") == "reactions":
            pool = list(npc.lines.get("reactions", [])) if isinstance(npc.lines, dict) else []
            line = pool[sum(1 for v in s.rule_state.violations) % len(pool)] if pool else None
        if not line:
            return []
        ch: Any = "whisper" if channel == "whisper" else "room"
        s.chat_log.append(ChatLine(npc.handle, line, ch, s.handle if ch == "whisper" else None))
        e = {"event_id": event_id}
        typing = StoryTypingStep(**e, npc=npc.id, handle=npc.handle, sec=min(3.0, 0.4 + len(line) / 8))
        chat = StoryChatStep(**e, npc=npc.id, handle=npc.handle, line=line, scripted=True, channel=ch)
        return [typing, chat]

    def poll(self, s: GameSession) -> list[SseEvent]:
        """지금 발동해야 할 이벤트를 한 번씩 실행하고 클라이언트로 보낼 이벤트를 돌려준다."""
        act = self._content.acts.get(f"act{s.act}")
        if act is None or not s.connected:
            return []
        out: list[SseEvent] = self._advance(s)
        progressed = True
        while progressed:  # 이벤트 하나가 시계를 옮기면 같은 호출에서 뒤 이벤트도 본다
            progressed = False
            for ev in act.events:
                if ev.id in s.events_done or ev.id in s.events_running or ev.when is None:
                    continue
                if not self._steps_of(ev) and not ev.effects:
                    continue  # 그룹 채팅 지시처럼 연출·효과가 없는 것은 디렉터·오케스트레이터 몫
                if ev.night and ev.night != s.night:
                    continue
                if ev.scene and ev.scene != s.scene:
                    continue  # 4막 장면 이벤트는 그 장면에서만 (예: PC방)
                # 플레이어 행동 조건은 act_on에서. 단 '시간 또는 행동'(any)처럼
                # 시계만으로 풀리는 갈래는 여기서 본다 (행동 조건은 행동이 없으니 거짓)
                try:
                    if not _holds(ev.when, s, s.events_done):
                        continue
                except _Unsupported:
                    continue
                out += self._start(s, ev)
                progressed = True
        return out

    def trigger(self, s: GameSession, on: str, value: str) -> list[SseEvent]:
        """플레이어 행동으로 발동하는 이벤트 (`when: {on, value}`). 값이 정확히 같을 때만, 한 번만."""
        act = self._content.acts.get(f"act{s.act}")
        if act is None:
            return []
        out: list[SseEvent] = []
        for ev in act.events:
            w = ev.when or {}
            if ev.id not in s.events_done and w.get("on") == on and str(w.get("value")) == value:
                out += self._run(s, ev)
        return out

    def act_on(self, s: GameSession, on: str, **detail: str | None) -> list[SseEvent]:
        """플레이어 행동(명령어, 미디어, 종료 등)으로 풀리는 이벤트를 바로 발동한다. 한 번씩만.

        조건에 `on`이 들어 있는 이벤트만 본다. 시계 이벤트가 행동 때문에 앞당겨 발동하지 않게 하려는 것.
        """
        act = self._content.acts.get(f"act{s.act}")
        if act is None:
            return []
        ctx = {"on": on, **{k: v for k, v in detail.items() if v is not None}}
        out: list[SseEvent] = []
        for ev in act.events:
            if ev.id in s.events_done or ev.id in s.events_running or ev.when is None:
                continue
            if (ev.night and ev.night != s.night) or not _mentions_on(ev.when):
                continue
            try:
                if not _holds(ev.when, s, s.events_done, ctx):
                    continue
            except _Unsupported:
                continue
            out += self._run(s, ev)
        return out

    def open_game(self, s: GameSession) -> list[SseEvent]:
        """가입 직후: game_start 이벤트와 그것에 바로 이어지는 이벤트까지 (프롤로그 독백).

        이어지는 이벤트는 when이 after 하나뿐인 것만 본다.
        """
        act = self._content.acts.get(f"act{s.act}")
        if act is None:
            return []
        before = set(s.events_done)
        # game_start 이벤트의 화면(가입 화면)은 이미 지나왔다. 효과만 적용하고 내보내지 않는다
        self.act_on(s, "game_start")
        out: list[SseEvent] = []
        fresh = set(s.events_done) - before
        for ev in act.events:
            if ev.id in s.events_done or not ev.when or list(ev.when) != ["after"]:
                continue
            if ev.when["after"] in fresh:
                out += self._run(s, ev)
                fresh.add(ev.id)
        return out

    def quit(self, s: GameSession) -> tuple[bool, list[str]]:
        """접속 종료 시도. (가로막혔는가, 밤 끝 독백).

        - 종료에 반응하는 이벤트가 있으면 (예: 1막 02:22 전 종료 → ev_222)
          그것을 시계 연출로 시작하고 종료를 막는다.
        - 아니면 이 밤의 밤 끝 이벤트(ev_night_end_*)를 마무리해 효과를 적용한다.
          일찍 끊어도 밤을 끝낸 것으로 본다.
        """
        act = self._content.acts.get(f"act{s.act}")
        if act is None:
            return False, []
        ctx = {"on": "player_command_quit"}
        mine = [e for e in act.events if not e.night or e.night == s.night]
        for ev in mine:
            if ev.id.startswith("ev_night_end") or ev.id in s.events_done or ev.id in s.events_running:
                continue
            if ev.when is None or not _mentions_on(ev.when):
                continue
            try:
                if _holds(ev.when, s, s.events_done, ctx):
                    self._start(s, ev)
                    return True, []
            except _Unsupported:
                continue
        end = next((e for e in mine if e.id.startswith("ev_night_end")), None)
        if end is None:
            return False, []
        for pb in list(s.playbacks):  # 진행 중인 연출은 기다림 없이 마무리
            self._drain(s, pb, hurry=True)
        if end.id not in s.events_done:
            self._run(s, end)
        lines = [ln for step in end.sequence if "monologue" in step for ln in step["monologue"]]
        return False, lines

    def night_end(self, s: GameSession) -> list[SseEvent]:
        """밤이 끝났으면 이 밤의 끝 이벤트(ev_night_end_*)를 한 번 발동한다. 이미 했으면 빈 목록."""
        if not s.clock.night_over:
            return []
        act = self._content.acts.get(f"act{s.act}")
        if act is None:
            return []
        mine = [e for e in act.events if not e.night or e.night == s.night]
        end = next((e for e in mine if e.id.startswith("ev_night_end")), None)
        if end is None or end.id in s.events_done:
            return []
        return self._run(s, end)

    def fire(self, s: GameSession, event_id: str) -> list[SseEvent]:
        """스토리 디렉터가 고른 이벤트를 한 번만 발동한다 (조건과 상관없이)."""
        act = self._content.acts.get(f"act{s.act}")
        ev = next((e for e in act.events if e.id == event_id), None) if act else None
        if ev is None or ev.id in s.events_done:
            return []
        return self._run(s, ev)

    def _run(self, s: GameSession, ev: Any) -> list[SseEvent]:
        """플레이어 행동·디렉터가 부른 이벤트: 기다림 없이 한 번에 내보낸다."""
        out = self._start(s, ev)
        pb = next((p for p in s.playbacks if p.event_id == ev.id), None)
        return out + (self._drain(s, pb, hurry=True) if pb else [])

    def _start(self, s: GameSession, ev: Any) -> list[SseEvent]:
        """시계 기반 이벤트: 시작 시각만 고정하고, 단계는 시계가 따라올 때마다 하나씩 내보낸다."""
        s.events_running.add(ev.id)
        out: list[SseEvent] = []
        if ev.force_clock and self._force_clock(s, ev.force_clock):
            out.append(StoryClockStep(event_id=ev.id, mode="force", time=ev.force_clock))
        judge = [{_OUTCOMES: None}] if ev.outcomes else []
        pb = Playback(
            ev.id,
            [*self._steps_of(ev), *judge, *ev.after],
            list(ev.effects),
            outcomes=list(ev.outcomes),
            sent_at_start=s.messages_sent,
            violations_at_start=len(s.rule_state.violations),
            in_room_at_start=s.screen == "chat_room",
        )
        s.playbacks.append(pb)
        return out + self._drain(s, pb)

    def _advance(self, s: GameSession) -> list[SseEvent]:
        out: list[SseEvent] = []
        for pb in list(s.playbacks):
            out += self._drain(s, pb)
        return out

    def _drain(self, s: GameSession, pb: Playback, hurry: bool = False) -> list[SseEvent]:
        """다음 단계로 간다. delay_sec는 게임 시계로, wait_player는 플레이어 발화나 제한 시간까지 기다린다."""
        out: list[SseEvent] = []
        hurry = hurry or s.clock.night_over  # 밤이 끝났으면 남은 연출을 기다림 없이 마무리한다
        while pb.steps:
            now = s.clock.now
            if not hurry and pb.hold_until is not None:
                released = now >= pb.hold_until or (
                    pb.wait_sent_from is not None and s.messages_sent > pb.wait_sent_from
                )
                if not released:
                    return out
            pb.hold_until = pb.wait_sent_from = None
            step = pb.steps.pop(0)
            (name, arg), *_ = step.items()
            if name == _OUTCOMES:
                out += self._judge_outcomes(s, pb)
                continue
            branch = self._branch(s, pb.event_id, step)
            if branch is not None:  # chance / if: 고른 갈래를 앞에 끼워 넣는다
                pb.steps[:0] = branch
                continue
            if name == "unlock_clue":
                out += self._unlock(s, arg, pb.event_id)
                continue
            if name == "advance_clock":
                minutes = float(arg)
                s.clock.set_time(self._clamp(s, s.clock.now + timedelta(minutes=minutes)))
                out.append(StoryClockStep(event_id=pb.event_id, mode="advance", minutes=minutes))
                continue
            if name == "delay_sec":
                pb.hold_until = s.clock.now + timedelta(seconds=float(arg))
            elif name == "wait_player":
                pb.hold_until = s.clock.now + timedelta(seconds=self._wait_seconds(s, arg))
                pb.wait_sent_from = s.messages_sent
            else:
                out += self._step(s, pb.event_id, step)
        if pb.steps or pb.hold_until is not None and not hurry:
            return out
        for effect in pb.effects:
            out += self._effect(s, pb.event_id, effect)
        out.append(self._patch(s))
        s.playbacks.remove(pb)
        s.events_running.discard(pb.event_id)
        s.events_done.add(pb.event_id)
        return out

    def _visible_options(self, s: GameSession, arg: dict[str, Any]) -> list[StoryChoiceOption]:
        """자정 선택지 중 지금 보이는 것만 (판정은 EndingJudge, 코드 조건)."""
        from app.game.endings import EndingJudge  # endings → rules → ai → session 순환을 피한다

        if self._endings is None:
            self._endings = EndingJudge(self._content)
        visible = set(self._endings.visible_choices(s))
        return [
            StoryChoiceOption(id=o["id"], label=o["label"])
            for o in arg.get("options", [])
            if o["id"] in visible
        ]

    @staticmethod
    def _fill_name(name: str, s: GameSession) -> str:
        """{player_real_name} 자리에 플레이어가 입력한 본명. 이 세션 플레이어 본인에게만 보인다."""
        return (s.real_name or "") if name == "{player_real_name}" else name

    @staticmethod
    def _steps_of(ev: Any) -> list[dict[str, Any]]:
        """sequence가 없는 이벤트의 lines·opening을 연출 단계로 바꾼다 (content 문장 그대로)."""
        if ev.sequence:
            return list(ev.sequence)
        ch = {"channel": ev.channel} if ev.channel else {}
        if ev.type == "monologue" and ev.lines:
            return [{"monologue": list(ev.lines)}]
        if ev.npc and (ev.lines or ev.opening):
            return [{"npc_scripted": {"npc": ev.npc, "line": ln, **ch}} for ln in [*ev.lines, *ev.opening]]
        return []

    def _judge_outcomes(self, s: GameSession, pb: Playback) -> list[SseEvent]:
        """이벤트 중 플레이어가 한 일(코드 기록)로 결과를 정한다. 맞는 것은 모두 적용한다."""
        since = s.rule_state.violations[pb.violations_at_start :]
        broke = {v.rule_id for v in since}
        out: list[SseEvent] = []
        for o in pb.outcomes:
            if all(self._outcome_holds(k, v, s, pb, broke) for k, v in o.when.items()):
                for effect in o.effects:
                    out += self._effect(s, pb.event_id, effect)
        return out

    @staticmethod
    def _outcome_holds(k: str, v: Any, s: GameSession, pb: Playback, broke: set[str]) -> bool:
        if k == "player_sent":
            return (s.messages_sent > pb.sent_at_start) == bool(v)
        if k == "rule_violated":
            return v in broke
        if k == "not_violated":
            return v not in broke
        if k == "player_left_room_before":
            return not pb.in_room_at_start  # 그 시각 전에 이미 대화방을 나가 있었다
        return False

    def _branch(self, s: GameSession, event_id: str, step: dict[str, Any]) -> list[dict[str, Any]] | None:
        """서버 전용 분기. chance는 세션마다 정해진 난수, if는 코드 조건. 분기가 아니면 None."""
        if "chance" in step:
            arg = step["chance"]
            roll = random.Random(f"{s.session_id}:{event_id}:chance").random()
            return list(arg.get("then", [])) if roll < float(arg.get("p", 0)) else list(arg.get("else", []))
        if "if" in step:
            try:
                ok = _holds(step["if"] or {}, s, s.events_done)
            except _Unsupported:
                ok = False
            return list(step.get("then" if ok else "else", []))
        return None

    def _wait_seconds(self, s: GameSession, arg: Any) -> float:
        if isinstance(arg, dict) and "seconds" in arg:
            return float(arg["seconds"])
        mode = self._content.difficulty.modes[s.difficulty]
        return float(mode.wait_player_sec)

    def _force_clock(self, s: GameSession, hhmm: str) -> bool:
        h, m = (int(x) for x in hhmm.split(":"))
        target = s.clock.now.replace(hour=h, minute=m, second=0)
        if h < 12 and s.clock.now.hour >= 12:
            target += timedelta(days=1)
        target = self._clamp(s, target)
        if target <= s.clock.now:
            return False
        s.clock.set_time(target)
        return True

    @staticmethod
    def _clamp(s: GameSession, t: datetime) -> datetime:
        return min(t, s.clock.night.end)

    def _step(self, s: GameSession, event_id: str, step: dict[str, Any]) -> list[SseEvent]:
        """YAML 연출 단계를 StoryEvent로 바꾼다 (architecture.md 6장 표). 서버 전용 단계는 보내지 않는다."""
        (name, arg), *_ = step.items()
        e = {"event_id": event_id}
        match name:
            case "system_msg":
                return [StorySystemMsgStep(**e, text=arg)]
            case "npc_scripted":
                s.human.human_chars += len(arg.get("line") or "")
                return self._scripted(s, event_id, arg, arg.get("channel"))
            case "audio_duck":
                return [StoryAudioDuckStep(**e, **arg)]
            case "audio_release":
                return [StoryAudioReleaseStep(**e, **arg)]
            case "fx_ramp":
                return [StoryFxRampStep(**e, **arg)]
            case "sfx":
                return [StorySfxStep(**e, name=arg)]
            case "screen":
                return [StoryScreenStep(**e, name=arg)]
            case "offscreen_voice":
                return [StoryOffscreenVoiceStep(**e, text=arg)]
            case "monologue":
                return [StoryMonologueStep(**e, lines=arg)]
            case "mirror_typing":
                return [StoryMirrorTypingStep(**e, **{"while": arg.get("while")} if arg else {})]
            case "narration":
                return [StoryNarrationStep(**e, text=arg)]
            case "lights_off":
                return [StoryLightsOffStep(**e, **arg)]
            case "laptop_clock":
                return [StoryLaptopClockStep(**e, text=str(arg))]
            case "laptop_screen":
                return [StoryLaptopScreenStep(**e, **arg)]
            case "screen_insert":
                return [StoryScreenInsertStep(**e, text=arg["text"], from_id=arg.get("from"))]
            case "slow_turn":
                return [StorySlowTurnStep(**e, **arg)]
            case "echo_deleted_sentences":
                lines = self._selector.midnight_echo(s.traces, s.real_name)
                return [StoryEchoPlayerStep(**e, text=t) for t in lines]
            case "choice":
                return [StoryChoiceStep(**e, options=self._visible_options(s, arg))]
            case "play_audio":
                return [
                    StoryPlayAudioStep(**e, asset=arg["asset"], sec=arg.get("sec"), quiet=arg.get("quiet"))
                ]
            case "vhs_still":
                return [StoryVhsStillStep(**e, still=str(arg))]
            case "text_insert":
                return [StoryTextInsertStep(**e, text=str(arg))]
            case "note_from":
                handle = self._content.characters[arg["npc"]].handle
                return [StoryNoteFromStep(**e, npc=arg["npc"], handle=handle, text=arg["text"])]
            case "list_reveal":
                names = [self._fill_name(n, s) for n in arg.get("names", [])]
                return [StoryListRevealStep(**e, title=arg.get("title", ""), names=names)]
            case "input_prefill":
                mine = [c.text for c in s.chat_log if c.speaker == s.handle]
                text = echo_text(self._selector, s.traces, "latest", s.real_name, mine)
                speed = arg.get("typing") if arg.get("typing") in ("slow", "normal") else "slow"
                return [StoryInputPrefillStep(**e, text=text, typing=speed)] if text else []
            case "room_vhs_focus":
                return [StoryRoomVhsFocusStep(**e, target=str(arg))]
            case "room_count_display":
                # 인원 표시가 목록보다 한 명 많은 상태 (규칙 11 판정용). 화면 표시는 아직 명세에 없다
                s.rule_state.phantom_active = isinstance(arg, dict) and arg.get("shown") == "+1"
            case "echo_player_message":
                mine = [c.text for c in s.chat_log if c.speaker == s.handle]
                text = echo_text(self._selector, s.traces, "latest", s.real_name, mine)
                return [StoryEchoPlayerStep(**e, text=text)] if text else []
        return []  # delay_sec, wait_player 등 서버 전용

    def _effect(self, s: GameSession, event_id: str, effect: dict[str, Any]) -> list[SseEvent]:
        # 한 줄에 효과가 여럿일 수 있다 (예: { set_scene: sc_pcbang, advance_clock_to: "21:00" })
        out: list[SseEvent] = []
        for name, arg in effect.items():
            out += self._effect_one(s, event_id, name, arg)
        return out

    def _effect_one(self, s: GameSession, event_id: str, name: str, arg: Any) -> list[SseEvent]:
        if name == "set_scene":
            s.scene = str(arg)
            if s.scene == "sc_pcbang":
                s.screen = "offline"  # PC방은 오프라인 장면 (다시 불러와도 같은 화면)
            return [StatePatchEvent(patch=Patch(scene=s.scene, screen=s.screen))]
        if name == "advance_clock_to":
            if self._force_clock(s, str(arg)):
                return [StoryClockStep(event_id=event_id, mode="force", time=str(arg))]
            return []
        if name == "give_letter":
            if arg not in s.letters:
                s.letters.append(arg)
                return [StoryLetterStep(event_id=event_id, version=arg)]
        elif name == "start_countdown":
            s.clock.start_countdown(int(arg))
        elif name == "set_flag":
            s.flags.add(arg)
        elif name == "set_npc_mode":
            if "timestamp" in arg:
                s.npc_stamps[arg["npc"]] = str(arg["timestamp"])
        elif name == "set_star":
            # 대화명에 ★을 붙인다 (규칙 9: ★ 없는 사람에게 귓속말하면 위반)
            s.rule_state.starred.add(self._content.characters[arg].handle)
            return s.room_patch()
        elif name == "set_counter":
            # {name: "+1"}은 더하기, {name: 3}은 그 값으로
            for key, val in arg.items():
                text = str(val)
                s.counters[key] = (
                    s.counters.get(key, 0) + int(text) if text.startswith(("+", "-")) else int(text)
                )
        elif name == "unlock_clue":
            return self._unlock(s, arg, event_id)
        elif name in ("unlock_area", "unlock_action"):
            s.areas.add(arg)
        elif name == "trust":
            ch = self._content.characters.get(arg["npc"])
            before = s.trust_of(arg["npc"], ch.trust_initial if ch else 0)
            s.npc_trust[arg["npc"]] = max(0, min(100, before + int(arg["delta"])))
        elif name == "trigger":
            # 연출·효과가 있는 이벤트만 바로 발동한다 (그룹 채팅 이벤트는 디렉터·오케스트레이터 몫)
            act = self._content.acts.get(f"act{s.act}")
            target = next((e for e in act.events if e.id == arg), None) if act else None
            if target is not None and (target.sequence or target.effects):
                if target.id not in s.events_done and target.id not in s.events_running:
                    return self._start(s, target)
        return []

    def _unlock(self, s: GameSession, clue_id: str, event_id: str) -> list[SseEvent]:
        if clue_id in s.clues:
            return []
        s.clues.add(clue_id)
        return [StoryClueStep(event_id=event_id, clue_id=clue_id)]

    @staticmethod
    def _patch(s: GameSession) -> StatePatchEvent:
        return StatePatchEvent(
            patch=Patch(
                game_clock=s.clock.iso(),
                countdown_seconds=s.clock.countdown_seconds(),
                scene=s.scene,
                letters=s.visible_letters(),
                unlocked_areas=sorted(s.areas),
            )
        )
