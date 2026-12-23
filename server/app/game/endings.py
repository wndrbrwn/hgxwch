"""엔딩 판정과 4막 규칙 작성자 지목. 전부 코드 조건으로만 정하고 LLM은 관여하지 않는다.

- 우선순위: 배드 → D → A → C → B (content/acts/act4.yaml endings.priority)
- 지목: 규칙당 1회. 근거 단서가 있어야 NPC가 인정한다. 찍어서 맞히기는 안 통한다.
- 엔딩 D: 답장은 판정 없이 PII 필터를 거쳐 기록만 한다. 통과 못 하면 '…'. 상우의 대답은 만들지 않는다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Literal, cast

from app.api.models import (
    ChoiceId,
    RuleNoteEntry,
    StoryChatStep,
    StoryEvent,
    StoryMonologueStep,
    StoryNarrationStep,
    StoryScreenInsertStep,
    StorySystemMsgStep,
    StoryTextInsertStep,
)
from app.content import ContentBundle
from app.game.rules import RuleEngine
from app.game.session import ChatLine, GameError, GameSession
from app.game.traces import PiiFilter
from app.textnorm import nfkc, squash

EndingId = Literal["A", "B", "C", "D", "bad"]
Verdict = Literal["acknowledged", "denied", "confused"]

TOTAL_LETTERS = 7
NOTE_MEMO_MAX = 200  # 규칙 노트 메모 글자 수 상한 (다른 입력창과 같은 200자)
NOTE_GUESS_MAX = 12  # 작성자 추측은 대화명 길이까지
# 규칙 5는 단서 이름이 따로 없는 흔적 단서도 근거가 된다 (common.yaml rule_note.act4_accusation)
_EXTRA_EVIDENCE: dict[int, tuple[str, ...]] = {5: ("c_rule5_trace",)}
_BLANK = "…"
_EPILOGUE_EVENT = "ev_epilogue_2007"
_SCENE_EVENT = "ev_ending"
_NOTICE = re.compile(r"공지 '([^']+)'")  # epilogue_frame 안의 서비스 종료 공지 문구


@dataclass(frozen=True)
class AccuseResult:
    verdict: Verdict
    rule_no: int
    # 인정 시 그 규칙을 쓴 NPC id. 그 밖에는 None (정답을 흘리지 않는다)
    npc: str | None = None


class EndingJudge:
    def __init__(
        self, content: ContentBundle, engine: RuleEngine | None = None, pii: PiiFilter | None = None
    ) -> None:
        self._content = content
        self._engine = engine or RuleEngine(content)
        self._pii = pii or PiiFilter()
        self._rules = {r.no: r for r in content.rules.rules}
        self._by_handle = {c.handle: c.id for c in content.characters.values() if c.controlled_by != "script"}
        # 입력한 대화명을 등장인물 대화명 그대로의 표기로 (전각·공백·대소문자 차이를 없앤다)
        self._canon = {squash(h): h for h in self._by_handle}
        self._evidence = self._collect_evidence()
        self._epilogues: dict[str, str] = {}
        self._scenes: dict[str, list[dict[str, Any]]] = {}
        self._notice: str | None = None
        for act in content.acts.values():
            if act.endings:
                m = _NOTICE.search(act.endings.epilogue_frame)
                self._notice = m.group(1) if m else None
                self._epilogues = {e.id: e.epilogue_2007 for e in act.endings.items}
                self._scenes = {e.id: e.scene for e in act.endings.items}

    # ------------------------------------------------------------------ 근거 단서

    def _collect_evidence(self) -> dict[int, set[str]]:
        ev: dict[int, set[str]] = {n: set() for n in self._rules}
        for t in self._content.common.tell_clues:
            if t.id == "c_tell_decoy":  # 함정 단서는 근거가 아니다
                continue
            for rid in t.rules:
                ev.setdefault(int(rid[1:]), set()).add(t.id)
        for r in self._content.common.reaction_events:
            rules = r.when.get("rules", []) if isinstance(r.when, dict) else []
            for eff in r.effects:
                clue = eff.get("unlock_clue") if isinstance(eff, dict) else None
                if clue:
                    for rid in rules:
                        ev.setdefault(int(rid[1:]), set()).add(clue)
        for n, ids in _EXTRA_EVIDENCE.items():
            ev.setdefault(n, set()).update(ids)
        return ev

    def has_evidence(self, s: GameSession, rule_no: int) -> bool:
        return bool(self._evidence.get(rule_no, set()) & s.clues)

    # ------------------------------------------------------------------ 규칙 노트

    def write_note(self, s: GameSession, entry: RuleNoteEntry) -> bool:
        """플레이어가 적은 노트를 저장한다. 없는 규칙이나 너무 긴 글은 받지 않는다.

        accused(지목 1회)는 서버만 바꾼다. 노트를 고쳐도 지목 기록은 그대로 둔다.
        """
        if entry.rule_no not in self._rules:
            return False
        if len(entry.memo) > NOTE_MEMO_MAX or len(entry.author_guess or "") > NOTE_GUESS_MAX:
            return False
        prev = s.rule_notes.get(entry.rule_no)
        accused = prev.accused if prev is not None else False
        guess = self.canonical_handle(entry.author_guess) if entry.author_guess else entry.author_guess
        s.rule_notes[entry.rule_no] = entry.model_copy(update={"accused": accused, "author_guess": guess})
        return True

    def canonical_handle(self, handle: str) -> str:
        """'００００', ' 별사탕 '처럼 적어도 등장인물 대화명으로 본다.

        'none'(작성자 없음)과 모르는 이름은 그대로 둔다.
        """
        key = squash(handle)
        if key == "none":
            return "none"
        return self._canon.get(key, handle.strip())

    # ------------------------------------------------------------------ 지목

    def accuse(self, s: GameSession, rule_no: int, handle: str) -> AccuseResult:
        if s.act != 4:
            raise GameError("not_act4")
        rule = self._rules.get(rule_no)
        if rule is None:
            raise GameError("unknown_rule")
        note = s.rule_notes.get(rule_no) or RuleNoteEntry(rule_no=rule_no)
        if note.accused:
            raise GameError("already_accused")
        s.rule_notes[rule_no] = note.model_copy(update={"accused": True})  # 맞든 틀리든 한 번 쓴다
        if handle == "none":
            # 작성자 없음 지목은 NPC 인정 대상이 아니다. 기록만 남긴다
            return AccuseResult("confused", rule_no)
        handle = self.canonical_handle(handle)
        npc = self._by_handle.get(handle)
        if rule.author is None:
            # 아무도 쓰지 않은 규칙 (또는 원본 규칙): 지목당한 쪽이 조용히 당황한다
            return AccuseResult("confused", rule_no)
        if npc != rule.author:
            return AccuseResult("denied", rule_no)
        if not self.has_evidence(s, rule_no):
            return AccuseResult("denied", rule_no)  # 맞아도 '증거 있음?'
        return AccuseResult("acknowledged", rule_no, npc)

    def accusation_reaction(self, s: GameSession, handle: str, result: AccuseResult) -> list[StoryEvent]:
        """지목당한 사람이 그 자리에서 하는 말 (common.yaml accusation_lines). PC방에 같이 있을 때만."""
        npc = self._by_handle.get(self.canonical_handle(handle))
        if npc is None or s.scene != "sc_pcbang" or (npc == "eunhasu" and "ev_eunhasu" not in s.events_done):
            return []
        table = self._content.common.rule_note.get("accusation_lines", {})
        if result.verdict == "acknowledged":
            lines = table.get("acknowledged", {}).get(result.rule_no, [])
        else:
            pool = table.get(result.verdict, {}).get(npc, [])
            lines = [pool[result.rule_no % len(pool)]] if pool else []
        e = {"event_id": "accusation"}
        if npc == "chulgeun":  # 빈자리. 모니터에 글자만 찍힌다
            return [StoryScreenInsertStep(**e, text=t, from_id=npc) for t in lines]
        who = self._content.characters[npc].handle
        s.chat_log += [ChatLine(who, t) for t in lines]
        return [StoryChatStep(**e, npc=npc, handle=who, line=t, scripted=True) for t in lines]

    # ------------------------------------------------------------------ 규칙 노트 완벽 (엔딩 D 조건)

    def rule_note_perfect(self, s: GameSession) -> bool:
        """사람이 쓴 규칙은 작성자를 맞게, r4·r10·r11·r12는 '작성자 없음'으로 적었는가."""
        for rule in self._rules.values():
            if rule.origin == "original":
                continue
            guess = (s.rule_notes.get(rule.no) or RuleNoteEntry(rule_no=rule.no)).author_guess
            if rule.origin == "added":
                if self._by_handle.get(guess or "") != rule.author:
                    return False
            elif guess != "none":
                return False
        return True

    # ------------------------------------------------------------------ 선택지

    def visible_choices(self, s: GameSession) -> list[ChoiceId]:
        out: list[ChoiceId] = ["mc_send", "mc_keep"]
        if "player_confessed" in s.flags:
            out.append("mc_tell")
        if "c_pager_number" in s.clues and self.rule_note_perfect(s):
            out.append("mc_page")  # 숨김 선택지: 조건을 채웠을 때만 보인다
        return out

    # ------------------------------------------------------------------ 엔딩

    def bad_ending(self, s: GameSession) -> bool:
        """규칙 위반 누적. 선택과 무관하게 언제든 발동한다."""
        return self._engine.bad_ending(s.rule_state, s.difficulty)

    def check_bad(self, s: GameSession) -> EndingId | None:
        if s.ending is None and self.bad_ending(s):
            s.ending = "bad"
            return "bad"
        return None

    def choose(
        self,
        s: GameSession,
        choice: ChoiceId,
        recipients: list[str] | None = None,
        reply_text: str | None = None,
    ) -> EndingId:
        if s.ending is not None:
            # 답이 오다가 끊겨 같은 것을 다시 고른 것이면 정해진 엔딩을 그대로 다시 준다
            if s.ending_record.get("choice") == choice:
                return cast(EndingId, s.ending)
            raise GameError("game_over")
        if s.act != 4 or "ev_midnight" not in s.events_done:
            raise GameError("not_midnight")
        if choice not in self.visible_choices(s):
            raise GameError("choice_hidden")  # 보이지 않는 선택지는 거절
        if self.bad_ending(s):
            s.ending = "bad"
            s.ending_record["choice"] = choice
            return "bad"
        ending: EndingId
        if choice == "mc_page":
            ending = "D"
            self._record_reply(s, reply_text)
        elif choice == "mc_send":
            # 같은 사람을 전각·띄어쓰기·대소문자만 바꿔 두 번 셀 수 없다
            names = {"".join(nfkc(r).replace("★", "").split()).casefold() for r in (recipients or [])} - {""}
            if s.letters_sent + len(names) != TOTAL_LETTERS:
                raise GameError("recipients_mismatch")
            s.letters_sent += len(names)
            ending = "A"
        elif choice == "mc_tell":
            if "confessed_all" not in s.flags:
                s.flags.add("eunhasu_said_only_ok")  # 은하수가 '응.'이라고만 하고 떠난다
                ending = "B"
            else:
                ending = "C"
        else:
            ending = "B"
        s.ending = ending
        s.ending_record["choice"] = choice
        return ending

    def scene(self, ending: EndingId, s: GameSession) -> list[StoryEvent]:
        """고른 뒤 2007년 공지 전에 나오는 장면 (act4 endings.scene). 자리표시자만 채운다.

        고백을 다 하지 않고 '은하수에게 말한다'를 골랐으면 (endings.C note)
        은하수가 '응.'이라고만 하고 떠나는 장면이 먼저 온다.
        """
        out: list[StoryEvent] = []
        e = {"event_id": _SCENE_EVENT}
        if "eunhasu_said_only_ok" in s.flags:
            out.append(self._chat("eunhasu", "응."))
            out.append(StoryNarrationStep(**e, text="은하수가 수첩을 덮고 일어나 나간다."))
        for step in self._scenes.get(ending, []):
            (name, arg), *_ = step.items()
            match name:
                case "npc_scripted":
                    out.append(self._chat(arg["npc"], arg["line"]))
                case "narration":
                    out.append(StoryNarrationStep(**e, text=arg))
                case "text_insert":
                    out.append(StoryTextInsertStep(**e, text=self._fill(arg, s)))
                case "screen_insert":
                    out.append(StoryScreenInsertStep(**e, text=arg["text"]))
                case "system_msg":
                    out.append(StorySystemMsgStep(**e, text=arg))
                case "monologue":
                    out.append(StoryMonologueStep(**e, lines=arg))
                case _:
                    raise ValueError(f"엔딩 장면에서 쓰지 않는 단계: {name}")
        return out

    def _chat(self, npc: str, line: str) -> StoryChatStep:
        who = self._content.characters[npc].handle
        return StoryChatStep(event_id=_SCENE_EVENT, npc=npc, handle=who, line=line, scripted=True)

    @staticmethod
    def _fill(text: str, s: GameSession) -> str:
        """플레이어 본인의 대화명·본명·답장(PII 필터를 거친 것)만 채운다."""
        values = {
            "{player_handle}": s.handle or "",
            "{player_real_name}": s.real_name or "",
            "{player_text}": s.ending_record.get("d_reply", _BLANK),
        }
        return re.sub(r"\{player_\w+\}", lambda m: values.get(m.group(), m.group()), text)

    def epilogue(self, ending: EndingId) -> list[StoryEvent]:
        """2007년 서비스 종료일의 마지막 접속. content 문장을 그대로 내보내고 설명을 덧붙이지 않는다."""
        steps: list[StoryEvent] = []
        if self._notice:
            steps.append(StorySystemMsgStep(event_id=_EPILOGUE_EVENT, text=self._notice))
        if ending in self._epilogues:
            steps.append(StoryMonologueStep(event_id=_EPILOGUE_EVENT, lines=[self._epilogues[ending]]))
        return steps

    def _record_reply(self, s: GameSession, text: str | None) -> None:
        safe = self._pii.safe(text, s.real_name) if text else None
        s.ending_record["d_reply"] = safe if safe else _BLANK
