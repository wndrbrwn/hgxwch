"""사실 기반 NPC 대화. 생성 → 검증 → (재생성 최대 2회) → fallback → 문장 단위 전송.

- 검증을 통과한 문장만 SSE로 나간다. 검증기는 필수 인자라 우회 경로가 없다.
- LLM 출력은 상태를 바꾸지 않는다. 이 모듈이 세션에 쓰는 것은 대화 기록(chat_log)뿐이다.
- 응답 전체를 모아 검증한 뒤 문장별로 흘린다. 스트리밍 도중 일부만 나가고 재생성되는 일을 막기 위해서다.
  LLM 지연은 '입력 중…' 표시 뒤에 숨는다.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import time
import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import nullcontext
from dataclasses import dataclass, replace
from functools import partial
from typing import Any

from app.ai.attribution import asks_author, others_of
from app.ai.conditions import CondContext, _clock_key
from app.ai.confirm import is_confirm_bait, is_unexplained_question
from app.ai.facts import PublicFacts, assemble
from app.ai.group import GroupOrchestrator, Turn
from app.ai.humanizer import Gate, Humanizer, is_meta
from app.ai.ownwords import keep_own_words
from app.ai.prompt import build_messages, member_lines, system_prompt
from app.ai.rag import BbsIndex
from app.ai.style import NUDGES as STYLE_NUDGES
from app.ai.style import broken, drop_clock, false_arrival, off_style
from app.ai.validator import NAME_TAIL, ReplyValidator, ValidationContext, Verdict, modern_word, squash
from app.ai.warm import PromptWarmer
from app.ai.written import (
    chat_line,
    hurt_line,
    last_resort,
    own_name_line,
    puzzled_line,
    real_name_line,
    topic_ready,
    unknown_line,
    written_line,
)
from app.api.models import Channel, LineView, NpcMessageEvent, NpcTypingEvent, SseEvent
from app.content import ContentBundle
from app.content.schemas import Character
from app.game.confession import LISTENER, confession_answer
from app.game.memory import classify
from app.game.session import CHAT_LOG_KEEP, ChatLine, GameSession, OwedReply
from app.game.topics import EMERGENCY, HURT, about_case, loose_topics, small_talk
from app.llm import ChatMessage, GenerationParams, LLMError, LLMGateway, LLMProvider, complete
from app.llm.gateway import LLMBudgetExceeded, cache_key
from app.llm.quota import CallQuota
from app.textnorm import is_question

log = logging.getLogger(__name__)

MAX_RETRIES = 2

# 재시도 때 덧붙이는 짧은 지시 (검증 실패 이유별). 비밀·사실 본문은 넣지 않는다
_LEAK_NUDGE = "그 얘기는 확인해 주지 않는다. 모르는 척 넘기거나 화제를 돌린다. 짧게."
RETRY_NUDGES: dict[str, str] = {
    "empty": "한 마디라도 대답한다.",
    "too_long": "더 짧게. 한두 문장.",
    "too_many_sentences": "더 짧게. 한두 문장.",
    "format": "꾸밈 없이 대화방에 치듯 한 줄로.",
    "narration": "지문이나 설명 없이, 키보드로 직접 친 말만 쓴다.",
    "meta_word": "대화방 사람으로서 짧게 받아친다. 자기 정체 얘기는 하지 않는다.",
    "anachronism": "1999년에 없는 말은 모른다. 그 낱말을 다시 쓰지 말고, 못 알아들은 듯 짧게 되묻는다.",
    "english": (
        "영어 문장은 쓰지 않는다. 반드시 한국어 문장으로 짧게 대답하고, "
        "영어는 Hi나 whatever 같은 낱말 하나만 섞는다."
    ),
    "false_arrival": "은하수는 지금 접속해 있지 않다. 왔다고 말하지 않는다. 상대의 말에만 답한다.",
    "broken": "상대의 말에 맞는 문장 하나를 끝까지 쓴다. 시각이나 조각난 낱말만 쓰지 않는다.",
    "garbled": "한글로만 쓴다. 한자나 영어 조각을 낱말에 섞지 않는다.",
    "ai_tone": "친구에게 치듯 짧고 무심하게. 정중한 설명투는 쓰지 않는다.",
    "repeat": "방금 한 말이나 상대가 한 말을 되풀이하지 않는다. 다른 말로 짧게.",
    "wrong_person": "방금 말을 건 사람에게 대답한다. 다른 회원의 이름을 부르지 않는다.",
    "explains": "왜 그런지, 누가 그랬는지는 모른다. 단정하지 말고 모르겠다는 듯, 꺼림칙하다는 듯 짧게.",
}
_THINKING = re.compile(r"<think>.*?(</think>|\Z)", re.DOTALL)  # 모델이 혼잣말로 남긴 생각 과정
REPLY_TOKENS = 64
CHAIN_MAX_SEC = (
    8.0  # 대답 하나에 이보다 오래 걸리는 PC에서는 연쇄 반응을 만들지 않는다 (수다 대본이 대신한다)
)
RETRY_TEMPERATURE = 0.9
SITUATION_EVENTS = 3  # 프롬프트에 넣는 최근 사건 수
RAG_TOP_K = 1  # NPC 프롬프트에 넣는 게시글 수
RAG_CHARS = 80  # 글당 최대 글자 수
RAG_MIN_SCORE = 5.5  # 이보다 낮으면 흔한 어미만 겹친 글이다 ('다들 뭐해요' ↔ '다들 힘내시오')
_SENTENCE_END = re.compile(r"(?<=[.!?…~])\s+|\n+")
_CLEAN = re.compile(r"^\s*<?[^>\s]{1,12}>\s*")  # 모델이 붙이는 "<대화명> " 머리말


def split_sentences(text: str) -> list[str]:
    return [p.strip() for p in _SENTENCE_END.split(text.strip()) if p.strip()]


def _whole(text: str) -> str:
    """길이 제한에 걸려 끊긴 말은 마지막으로 끝난 문장까지만 쓴다. 끝난 문장이 없으면 그대로 둔다."""
    ends = [m.end() for m in re.finditer(r"[.!?…~※]|[ㅋㅎㅠㅜ]{2,}", text)]
    return text[: ends[-1]] if ends else text


def _about_self(text: str, npc: Character) -> bool:
    """자기를 남처럼 적은 답 ('0000는 편지를 읽고 있음'). 별사탕은 원래 자기를 이름으로 부른다."""
    return npc.id != "byeolsatang" and bool(re.match(rf"{re.escape(npc.handle)}\s*(은|는|이|가)\s", text))


def _calls_other(text: str, others: list[str]) -> bool:
    """말을 건 사람이 아니라 다른 회원을 부르며 시작하는 답 ('은하수야 이거^^;;')."""
    return any(re.match(rf"{re.escape(h)}\s*(야|아)(?![가-힣])", text) for h in others)


def _spoken(text: str, handle: str) -> str:
    """소설처럼 쓴 답('별사탕은 웃으면서 "그랬어용"라고')이면 따옴표 속 말만 꺼낸다.

    답 전체를 감싼 따옴표도 벗긴다.
    """
    quoted = re.search(r'["“]([^"“”]{2,})(["”]|$)', text)
    if quoted is None:
        return text
    before = text[: quoted.start()].strip()
    if not before or re.match(rf"{re.escape(handle)}\s*(은|는|이|가|님)", before):
        return quoted.group(1)
    return text


def _clean(text: str, handle: str) -> str:
    if len(re.findall(r"['‘’]", text)) == 1:  # 열기만 하고 닫지 않은 따옴표
        text = text.strip().lstrip("'‘")
    # 자기 머리말: '<별사탕> ', '별사탕> ', '별사탕★: '. 3막에서 ★이 붙어도 같은 사람이다
    head = rf"^\s*(<\s*{re.escape(handle)}★?\s*>|{re.escape(handle)}★?\s*[>:])\s*"
    text = re.sub(head, "", text.strip(), count=1)
    text = _spoken(text.strip(), handle)
    # 모델이 자기 대화명에 어미만 붙여 첫 문장으로 쓰는 경우 ('출근중하오. 이런 때인가구려.')
    m = re.match(rf"{re.escape(handle)}[가-힣]{{0,3}}([.?!]+\s*|$)", text)
    if m:
        text = text[m.end() :]  # 그것뿐이면 빈 응답이 되어 다시 생성한다
    if text.startswith(f"{handle}:") or text.startswith(f"{handle} :"):
        text = text.split(":", 1)[1]
    text = _CLEAN.sub("", text, count=1).strip() if text.lstrip().startswith("<") else text.strip()
    return _own_lines(text, handle)


_TAG = re.compile(r"<([^<>\n]{1,12})>")
_LINE_SPEAKER = re.compile(r"^\s*([^\s:<>]{1,12})\s*:\s")


def _own_lines(text: str, handle: str) -> str:
    """모델이 대화를 이어 써서 다른 사람(플레이어 포함)의 줄까지 만들면 그 앞에서 자른다.

    다음 줄에 붙은 자기 대화명 머리말('<출근중> ')은 떼고 이어 쓴다.
    """
    kept: list[str] = []
    for i, line in enumerate(text.split("\n")):
        tag = _TAG.search(line)
        if tag is not None and tag.group(1).strip().rstrip("★") != handle:
            kept.append(line[: tag.start()])
            break
        if i > 0 and (m := _LINE_SPEAKER.match(line)) and m.group(1).rstrip("★") != handle:
            break
        kept.append(_TAG.sub("", line) if tag is not None else line)
        if i > 0 and line.lstrip().startswith(f"{handle}:"):
            kept[-1] = line.split(":", 1)[1]
    return "\n".join(part.strip() for part in kept if part.strip())


def _echoed_term(reply: str, player_text: str, vctx: ValidationContext) -> str | None:
    """누설로 걸린 낱말 중 플레이어도 쓴 것 (재시도 지시에 짚어 줄 낱말)."""
    said, got = squash(player_text), squash(reply)
    for term in (*vctx.leak_terms, *vctx.forbidden_terms):
        t = squash(term)
        if t and t in said and t in got:
            return term
    return None


ANSWER_WITHIN = 2  # 안부를 물은 뒤 다른 사람 말이 이만큼 끼어도 그 물음에 하는 대답으로 본다
REPEAT_LINES = 8  # 같은 말을 되풀이하는지 볼 때 돌아보는, 그 사람의 최근 줄 수
_REPEAT_MIN = 6  # '허허.' '그렇구려' 같은 입버릇은 되풀이해도 된다 (공백·기호 뺀 글자 수)


def drop_repeats(reply: str, own_recent: list[str], heard: str) -> str:
    """이 사람이 최근에 한 말, 상대 말을 그대로 되받은 문장을 뺀다. 남는 게 없으면 빈 문자열."""
    said = {squash(t) for t in own_recent}
    said |= {squash(p) for t in own_recent for p in split_sentences(t)}
    said.add(squash(heard))
    parts = split_sentences(reply)
    kept = [p for p in parts if len(squash(p)) < _REPEAT_MIN or squash(p) not in said]
    return reply if len(kept) == len(parts) else " ".join(kept)


def _to_the_table(channel: Channel, text: str) -> bool:
    """마주 앉은 자리에서 다 같이 들은 말. 묻는 말이나 아는 주제면 누군가는 받는다 ('이제 어떡하죠')."""
    return channel == "offline" and (is_question(text) or bool(loose_topics(text) or small_talk(text)))


PARROT_MIN = 10  # 이만큼 똑같이 이어지면 우연이 아니다 (띄어쓰기 뺀 글자 수)
PARROT_LINES = 12


def parrots(reply: str, others_said: list[str]) -> bool:
    """남이 방금 한 말을 제 얘기처럼 옮겼나 ('26일 이후로는 접속 안 했으니까'). 작은 모델이 자주 한다."""
    r = squash(reply)
    pieces = {r[i : i + PARROT_MIN] for i in range(len(r) - PARROT_MIN + 1)}
    return any(p in squash(t) for t in others_said for p in pieces)


BRIEF_CHARS = 50


def brief(reply: str) -> str:
    """대화방 한 번에 칠 만큼만. 첫 문장은 늘 두고, 50자를 넘기는 뒤 문장부터는 버린다."""
    kept: list[str] = []
    for p in split_sentences(reply):
        if kept and sum(map(len, kept)) + len(p) > BRIEF_CHARS:
            break
        kept.append(p)
    return " ".join(kept) or reply


def leak_terms_for(facts: PublicFacts, player_text: str) -> tuple[str, ...]:
    """숨긴 사실의 낱말은 언제나 막는다 (되받아 시인하는 것도 누설).
    모르는 사실의 낱말은 플레이어가 먼저 꺼낸 것이면 되받아도 된다 ('카세트? 모르오')."""
    said = squash(player_text)
    return (*facts.withheld_terms, *(t for t in facts.unknown_terms if squash(t) not in said))


@dataclass(frozen=True)
class ReplyOutcome:
    """NPC 대사 한 번의 결과. 본문은 담지 않는다."""

    session_id: str
    npc_id: str
    attempts: int
    reasons: tuple[str, ...]  # 검증 거절 사유(또는 llm:오류 이름), 시도 순서대로
    fallback: bool


def _sitting(session: GameSession, channel: Channel) -> str:
    """앉은 자리. 마지막 밤은 집 대화방과 PC방이 따로다."""
    return session.night if channel == "room" else f"{session.night}:offline"


class NpcDialogue:
    def __init__(
        self,
        content: ContentBundle,
        provider: LLMProvider | LLMGateway,
        validator: ReplyValidator,
        *,
        params: GenerationParams | None = None,
        chars_per_sec: float = 0.0,
        bbs_index: BbsIndex | None = None,
        sleep: Callable[[float], asyncio.Future[None] | None] | None = None,
        humanizer: Humanizer | None = None,
        outcome_sink: Callable[[ReplyOutcome], None] | None = None,
        reply_budget_sec: float | None = None,
        clock: Callable[[], float] = time.monotonic,
        warmer: PromptWarmer | None = None,
        chat_first: bool = False,
        quota: CallQuota | None = None,
        max_retries: int = MAX_RETRIES,
    ) -> None:
        self._content = content
        self._members = member_lines(content.characters)  # 모두에게 같은 목록 (앞부분 캐시를 나눠 쓴다)
        self._provider = provider
        self._validator = validator
        # 한 줄이면 충분하다. 길게 쓰기 시작하면 어차피 검증에서 걸리고, 로컬 CPU에서는 한 글자가 아깝다
        self._params = params or GenerationParams(max_tokens=REPLY_TOKENS, stop=["\n"], temperature=0.6)
        self._cps = chars_per_sec
        self._bbs = bbs_index
        self._sleep = sleep or asyncio.sleep
        self._group = GroupOrchestrator()
        self._human = humanizer
        self.fallbacks = 0  # 대체 대사를 낸 횟수 (평가·로그용. 게임 상태에는 쓰지 않는다)
        # 대답 하나에 쓰는 시간 상한. 넘으면 남은 재시도 대신 대체 대사 (느린 CPU에서 수십 초 기다리지 않게)
        self._budget = (
            reply_budget_sec
            if reply_budget_sec is not None
            else float(os.environ.get("REPLY_BUDGET_SEC", "30"))
        )
        self._clock = clock
        self._warmer = warmer
        self._chat_first = chat_first  # 작은 모델이면 잡담에 써 둔 맞장구를 먼저 쓴다 (written.chat_line)
        self._quota = quota or CallQuota()  # 무료 한도 (기본은 제한 없음)
        self._max_retries = max_retries
        self._pace: float | None = None  # 최근 대답 하나에 걸린 시간 (이동 평균, 초)
        self._outcome_sink = outcome_sink  # npc_replies 기록 (architecture 7: 검증 결과·재시도 수)

    # ------------------------------------------------------------------ 예열

    def warm_up(self, session: GameSession) -> None:
        """이 밤에 나올 사람들의 프롬프트 앞부분을 온 순서대로 미리 읽힌다 (로컬 모델에서만)."""
        if self._warmer is not None:
            self._warmer.add([partial(self._head, session, npc) for npc in self._tonight(session)])

    def _tonight(self, session: GameSession) -> list[Character]:
        act = self._content.acts.get(f"act{session.act}")
        if act is None:
            return []
        presence = act.presence
        if isinstance(presence, dict):
            presence = presence.get(session.night, [])
        coming = sorted((p for p in presence if p.join != "never"), key=lambda p: _clock_key(p.join))
        ids = list(dict.fromkeys([*(p.npc for p in coming), *act.offline_cast]))
        cast = (self._content.characters.get(i) for i in ids)
        return [c for c in cast if c is not None and c.uses_llm]

    def _head(self, session: GameSession, npc: Character) -> list[ChatMessage]:
        facts = assemble(self._content, npc, self._ctx(session, npc))
        facts = replace(facts, facts=[self._unname(t) for t in facts.facts])
        memory = session.memory_of(npc.id).prompt_lines()
        around = self.situation(session, npc)
        system = system_prompt(npc, facts, memory=memory, members=self._members, situation=around)
        return [
            ChatMessage(role="system", content=system),
            ChatMessage(role="user", content="[최근 대화]\n"),
        ]

    def _report(
        self, session: GameSession, npc: Character, attempts: int, reasons: list[str], ok: bool
    ) -> None:
        if self._outcome_sink is None:
            return
        try:
            self._outcome_sink(ReplyOutcome(session.session_id, npc.id, attempts, tuple(reasons), not ok))
        except Exception:  # 기록 실패로 대사가 막히면 안 된다
            log.exception("npc_replies 기록 실패")

    # ------------------------------------------------------------------ 누가 말하나

    def present_npcs(self, session: GameSession, *, lurkers: bool = False) -> list[Character]:
        """지금 방에 있고 LLM이 말할 수 있는 NPC. 잠수(lurker)는 말을 걸 때만 (lurkers=True) 센다."""
        act = self._content.acts.get(f"act{session.act}")
        if act is None:
            return []
        if session.scene == "sc_pcbang":
            return self._pcbang_cast(session, act)
        presence = act.presence
        if isinstance(presence, dict):
            presence = presence.get(session.night, [])
        now = session.clock.now.strftime("%H:%M")
        out: list[Character] = []
        for p in presence:
            if p.join == "never" or (p.lurker and not lurkers):
                continue
            npc = self._content.characters.get(p.npc)
            if npc is None or npc.controlled_by is not None:
                continue
            if _clock_key(now) < _clock_key(p.join):
                continue
            if p.leave is not None and _clock_key(now) >= _clock_key(p.leave):
                continue
            out.append(npc)
        return out

    def _pcbang_cast(self, session: GameSession, act: Any) -> list[Character]:
        """4막 PC방: 한자리에 앉은 사람들 (offline_cast). 은하수는 도착 이벤트(ev_eunhasu) 뒤부터."""
        out: list[Character] = []
        for npc_id in act.offline_cast:
            npc = self._content.characters.get(npc_id)
            if npc is None or not npc.uses_llm:
                continue
            if npc_id == "eunhasu" and "ev_eunhasu" not in session.events_done:
                continue
            out.append(npc)
        return out

    def choose_responder(
        self, session: GameSession, channel: Channel, to: str | None, text: str
    ) -> Character | None:
        present = self.present_npcs(session, lurkers=channel == "whisper")
        serious = bool({HURT, EMERGENCY} & set(small_talk(text)))  # 이런 말은 누구든 반드시 받는다
        if channel == "room":
            called = [n for n in self.present_npcs(session, lurkers=True) if n.called_in(text)]
            present = list({n.id: n for n in [*present, *called]}.values())
            # 자리 비운 사람은 부를 때만 고른다 (그래도 대답은 없다)
            present = [n for n in present if serious or n.called_in(text) or not self._away(session, n)]
        if channel == "whisper":
            return next((n for n in present if n.handle == to), None)
        if channel == "offline" and session.scene != "sc_pcbang":
            return None  # 오프라인 채널은 4막 PC방에서만
        if channel not in ("room", "offline") or not present:
            return None
        public = [c for c in session.chat_log if c.channel != "whisper"]
        facing = None
        if channel == "offline":
            facing = next((c.speaker for c in reversed(public) if c.speaker != session.handle), None)
        turn = self._group.pick_primary(
            present,
            text,
            public,
            session.handle or "손님",
            facing=facing,
            force=serious or self._first_words(session, channel) or _to_the_table(channel, text),
        )
        return turn.npc if turn else None

    @staticmethod
    def _first_words(session: GameSession, channel: Channel) -> bool:
        """이 자리에서 아직 대답을 못 받았나. 들어와서 한 첫 인사가 씹히면 방이 죽은 것처럼 보인다."""
        return channel in ("room", "offline") and session.human.greeted_night != _sitting(session, channel)

    @property
    def _slow(self) -> bool:
        return self._pace is not None and self._pace > CHAIN_MAX_SEC

    @staticmethod
    def _away(session: GameSession, npc: Character) -> bool:
        return session.human.is_away(npc.id, session.clock.now)

    @staticmethod
    def _history(
        session: GameSession, npc: Character, channel: Channel, speaker: str, text: str
    ) -> list[ChatLine]:
        """이 사람이 아는 최근 대화. 남의 귓속말은 빼고, 대화방에서 말할 때는 자기 귓속말도 뺀다."""
        lines = [
            c
            for c in session.chat_log
            if c.heard_by(npc.handle) and (channel == "whisper" or c.channel != "whisper")
        ]
        while lines and lines[-1].speaker == speaker and lines[-1].text in text:
            lines.pop()  # 지금 대답할 말은 따로 붙는다
        return lines

    def _awaited_answer(
        self, session: GameSession, channel: Channel, to: str | None, text: str
    ) -> tuple[Character, str] | None:
        """먼저 안부를 물은 회원에게 하는 대답인가. 딴 얘기나 되묻는 말이면 평소대로 고른다."""
        asked = session.awaited
        if asked is None:
            return None
        session.awaited = None  # 바로 다음 말만 대답으로 본다
        npc = self._content.characters[asked.npc]
        if channel != asked.channel or (channel == "whisper" and to != npc.handle):
            return None
        if len(session.chat_log) - 1 - asked.said_at > ANSWER_WITHIN or npc not in self.present_npcs(
            session, lurkers=True
        ):
            return None
        others = [n for n in self.present_npcs(session, lurkers=True) if n is not npc]
        if any(n.called_in(text) for n in others):
            return None
        if is_question(text) or about_case(text) or loose_topics(text) or is_meta(text) or modern_word(text):
            return None
        if {HURT, EMERGENCY, "grief", "greeting", "bye"} & set(small_talk(text)):
            return None
        return npc, asked.line

    # ------------------------------------------------------------------ 응답

    def _ctx(self, session: GameSession, npc: Character) -> CondContext:
        return CondContext(
            act=session.act,
            clock_hhmm=session.clock.now.strftime("%H:%M"),
            trust=session.trust_of(npc.id, npc.trust_initial),
            flags=frozenset(session.flags),
            clues=frozenset(session.clues),
        )

    @staticmethod
    def _recent(session: GameSession, npc: Character) -> list[str]:
        """이 사람이 최근에 한 말."""
        return [c.text for c in session.chat_log if c.speaker == npc.handle][-REPEAT_LINES:]

    def fallback_line(self, npc: Character, session: GameSession, text: str = "") -> str:
        """대체 대사. 플레이어 말에 맞는 주제 줄이 있으면 그것을, 없으면 default."""
        topics = (
            self._content.fallback[f"act{session.act}"].by_npc.get(npc.id)
            if f"act{session.act}" in self._content.fallback
            else None
        )
        if topics is None:
            for fb in self._content.fallback.values():
                if npc.id in fb.by_npc:
                    topics = fb.by_npc[npc.id]
                    break
        by_topic = topics or {}
        lines: list[str] = []
        if text:
            asked = loose_topics(text)
            # content에 적힌 순서대로 첫 주제를 고른다 (매번 같은 답이 나오게)
            lines = next(
                (
                    v
                    for k, v in by_topic.items()
                    if k != "default" and k in asked and v and topic_ready(session, k)
                ),
                [],
            )
        if not lines and (line := last_resort(self._content, session, npc, text)):
            return line
        lines = lines or by_topic.get("default") or ["..."]
        i = len(session.chat_log) % len(lines)
        # 이 NPC가 바로 전에 한 말과 같으면 다음 줄로 (LLM이 느릴 때 같은 대체 대사가 연달아 나오지 않게)
        # 대사가 여러 줄로 나뉘어 나갈 수 있어 마지막 줄이 후보의 일부여도 같은 말로 본다
        last = next((c.text for c in reversed(session.chat_log) if c.speaker == npc.handle), "")
        if len(lines) > 1 and last and (last in lines[i] or lines[i] in last):
            i = (i + 1) % len(lines)
        return lines[i]

    def _forbidden_terms(self, npc: Character) -> tuple[str, ...]:
        """never_say의 real_names.* 를 본명 목록으로. 자유 문장은 설명용이라 검사하지 않는다."""
        names = self._content.truth.real_names
        out: list[str] = []
        for item in npc.never_say:
            if item.startswith("f_"):
                continue
            if item == "real_names.*":
                out += [v for k, v in names.items() if k != "player" and not v.startswith("{")]
            elif item.startswith("real_names."):
                v = names.get(item.removeprefix("real_names."))
                if v and not v.startswith("{"):
                    out.append(v)
        return tuple(out)

    def _unname(self, text: str) -> str:
        """사실 본문의 본명('윤상우', '상우')을 대화명으로 바꾼다. 프롬프트에서 본명을 배우지 않게."""
        handles = {c.id: c.handle for c in self._content.characters.values()}
        for key, name in self._content.truth.real_names.items():
            handle = handles.get(key)
            if not handle or name.startswith("{"):
                continue
            text = text.replace(name, handle)
            if len(name) == 3:
                text = re.sub(rf"(?<![가-힣]){re.escape(name[1:])}{NAME_TAIL}", handle, text)
        return text

    def _given_names(self, npc: Character) -> tuple[str, ...]:
        """본명 금지 대상의 성을 뺀 이름 (세 글자 이름만: '윤상우' → '상우')."""
        return tuple(n[1:] for n in self._forbidden_terms(npc) if len(n) == 3)

    def relevant_lies(self, npc: Character, facts: PublicFacts, text: str) -> list[str]:
        """들은 말이 숨기는 일을 건드릴 때만 그 거짓말을 준다 (거짓말과 숨긴 사실의 낱말과 비교)."""
        fact_text = {f.id: f.text for f in self._content.truth.facts}
        heard = {w[:2] for w in re.findall(r"[가-힣A-Za-z0-9]{2,}", text)}
        out = []
        for lie in npc.lies:
            words = re.findall(r"[가-힣A-Za-z0-9]{2,}", f"{lie.claim} {fact_text.get(lie.about, '')}")
            if lie.claim in facts.lies and heard & {w[:2] for w in words}:
                out.append(lie.claim)
        return out

    def situation(self, session: GameSession, npc: Character) -> list[str]:
        """이 사람이 아는 요즘 일: 막 시작 상황 + 이번 막에서 이미 일어난 최근 사건 (content known)."""
        act = self._content.acts.get(f"act{session.act}")
        if act is None:
            return []
        seen = [
            line
            for ev in act.events
            if ev.id in session.events_done and (line := ev.known.get(npc.id) or ev.known.get("all"))
        ]
        return [t for t in (act.situation, *seen[-SITUATION_EVENTS:]) if t]

    def recall_posts(self, session: GameSession, npc: Character, text: str) -> list[str]:
        """질문과 관련된, 이 NPC가 읽었을 수 있는 게시글 요약. 권한은 BbsIndex가 코드로 거른다."""
        if self._bbs is None:
            return []
        hits = self._bbs.search(text, session.clock.now, npc_id=npc.id, limit=RAG_TOP_K)
        return [
            f"게시판 글 '{h.post.title}' ({h.post.meta.handle}, {h.post.meta.date}): "
            + " ".join(h.post.body.split("---")[0].split())[:RAG_CHARS]
            for h in hits
            if h.score >= RAG_MIN_SCORE  # 검색어가 없으면('ㅋㅋㅋ') 최신 글이 점수 0으로 온다
        ]

    async def _complete(
        self, session: GameSession, messages: list[ChatMessage], key: str | None, *, retry: bool = False
    ) -> str:
        # 첫 답은 차분하게, 재시도는 조금 흩뜨린다. 온도가 낮으면 막힌 말을 그대로 되풀이한다
        params = self._params
        if retry:
            params = params.model_copy(update={"temperature": max(params.temperature, RETRY_TEMPERATURE)})
        gateway = self._provider if isinstance(self._provider, LLMGateway) else None
        cached = gateway is not None and gateway.is_cached(key)
        if not cached:
            self._quota.spend(session.calls_by_act, session.act, session.source)
        try:
            if gateway is not None:
                done = await gateway.run("npc", session.session_id, messages, params, key=key)
            else:
                done = await complete(self._provider, messages, params)  # type: ignore[arg-type]
        except LLMBudgetExceeded:
            raise
        except LLMError as e:
            self._quota.breaker.fail(e)
            raise
        if not cached:
            self._quota.breaker.ok()
        text = _THINKING.sub("", done.text)
        return _whole(text) if done.stats.finish_reason == "length" else text

    def line_view(self, session: GameSession) -> LineView:
        """전화선 상태. 더 부를 수 없으면 no_carrier다. 대화는 써 둔 대사로 이어진다."""
        why = self._quota.blocked(session.calls_by_act, session.act, session.source)
        return LineView(
            units=sum(session.calls_by_act.values()),
            units_max=self._quota.limits.per_game or None,
            state="open" if why is None else "no_carrier",
        )

    def _cache_key(self, session: GameSession, npc: Character, text: str) -> str | None:
        if not isinstance(self._provider, LLMGateway):
            return None
        trust = session.trust_of(npc.id, npc.trust_initial) // 10
        # 세션 단위 캐시. 대답에는 그 플레이어의 대화명·최근 대화가 섞이므로 다른 플레이어에게 주지 않는다
        state = [
            session.session_id,
            f"act{session.act}",
            session.night,
            f"trust{trust}",
            *sorted(session.clues),
            *sorted(session.flags),
        ]
        return cache_key("npc", npc.id, state, text)

    async def generate(
        self,
        session: GameSession,
        npc: Character,
        text: str,
        *,
        channel: Channel = "room",
        speaker: str | None = None,
    ) -> tuple[str, int]:
        """검증을 통과한 응답 한 덩어리. 실패가 이어지면 fallback 대사. (본문, 시도 횟수)

        speaker는 text를 말한 사람 (연쇄 반응이면 다른 NPC). 비우면 플레이어.
        """
        fixed = (
            hurt_line(self._content, session, npc, text)
            or puzzled_line(self._content, session, npc, text)
            or real_name_line(self._content, session, npc, text)
            or own_name_line(self._content, session, npc, text)
        )
        if fixed is not None:
            self._report(session, npc, 1, [], ok=True)
            return fixed, 1
        speaker = speaker or session.handle or "손님"
        own = self._recent(session, npc)
        others_said = [
            c.text
            for c in session.chat_log[-PARROT_LINES:]
            if c.speaker != npc.handle and c.heard_by(npc.handle) and squash(c.text) not in squash(text)
        ]
        ctx = self._ctx(session, npc)
        facts = assemble(self._content, npc, ctx)
        if speaker == session.handle:
            fixed = unknown_line(self._content, session, npc, text, facts.revealed_secret_ids)
            if fixed is not None:
                self._report(session, npc, 1, [], ok=True)
                return fixed, 1
        posts = self.recall_posts(session, npc, text)
        facts = replace(facts, facts=[self._unname(t) for t in facts.facts])
        posts = [self._unname(t) for t in posts]
        around = self.situation(session, npc)
        hint = session.pending_hint[1] if session.pending_hint and session.pending_hint[0] == npc.id else None
        messages = build_messages(
            npc,
            facts,
            self._history(session, npc, channel, speaker, text),
            speaker,
            text,
            clock_hhmm=ctx.clock_hhmm,
            memory=session.memory_of(npc.id).prompt_lines(),
            hint=hint,
            members=self._members,
            posts=posts,
            situation=around,
            lies=self.relevant_lies(npc, facts, text),
            today=session.clock.now.date(),
        )
        vctx = ValidationContext(
            npc_id=npc.id,
            withheld_fact_ids=facts.withheld_fact_ids,
            withheld_texts=facts.withheld_texts,
            public_texts=(*facts.facts, *posts, *around),
            forbidden_terms=self._forbidden_terms(npc),
            given_names=self._given_names(npc),
            others=others_of(self._content, npc.id),
            # 비밀별 핵심 낱말 (characters secrets.leak_terms, 예: 출근중 '해고')도 열리기 전엔 막는다
            leak_terms=leak_terms_for(facts, text)
            + tuple(
                t for sec in npc.secrets if sec.id not in facts.revealed_secret_ids for t in sec.leak_terms
            ),
            confirm_bait=is_confirm_bait(text),
            unexplained_q=is_unexplained_question(text),
            asked_author=asks_author(text),
            player_text=text,
        )
        key = self._cache_key(session, npc, f"{channel} <{speaker}> {text}")
        others = [
            name
            for c in self._content.characters.values()
            if c.handle != speaker
            for name in (c.handle, c.handle[-2:], *c.nicknames)
        ]
        attempts = 0
        spare: str | None = None
        reasons: list[str] = []
        prompt = messages
        started = self._clock()
        # 모델이 아직 올라오는 중이면 상한까지 세워 두지 않고 바로 써 둔 대사로 간다
        ready = self._warmer is None or await self._warmer.ready()
        if not ready:
            reasons.append("loading")
        for _ in range(1 + self._max_retries if ready else 0):
            if attempts and self._budget > 0 and self._clock() - started >= self._budget:
                reasons.append("budget")
                break
            attempts += 1
            try:
                # 재시도는 캐시를 쓰지 않는다 (같은 원문이 또 나오므로)
                raw = await self._complete(
                    session, prompt, key if attempts == 1 else None, retry=attempts > 1
                )
                reply = drop_clock(keep_own_words(_clean(raw, npc.handle), npc.id, text), text)
            except LLMError as e:
                reasons.append(f"llm:{type(e).__name__}")
                break  # 상한 초과, Provider 장애 등. 같은 방법으로 다시 불러도 소용없다. 바로 fallback
            if _about_self(reply, npc):
                verdict = Verdict(False, "narration")
            elif _calls_other(reply, others):
                verdict = Verdict(False, "wrong_person")
            else:
                verdict = self._validator.check(reply, vctx)
            if verdict.ok:
                reply = brief(drop_repeats(reply, own, text))
                if not reply:
                    verdict = Verdict(False, "repeat")
                elif session.act < 4 and "은하수" not in session.live.room and false_arrival(reply):
                    verdict = Verdict(False, "false_arrival")
                elif parrots(reply, others_said):
                    verdict = Verdict(False, "repeat")
                elif broken(reply, npc.id, text):
                    verdict = Verdict(False, "broken")
                elif spare is None and not self._slow and off_style(reply, npc.id):
                    spare = reply  # 누설은 없고 말끝만 다르다. 한 번만 더 만들어 보고, 안 되면 이것을 쓴다
                    verdict = Verdict(False, "style")
            if verdict.ok:
                if hint is not None:
                    session.pending_hint = None
                self._report(session, npc, attempts, reasons, ok=True)
                return reply, attempts
            reasons.append(verdict.reason or "rejected")
            # 원문은 남기지 않는다 (플레이어 말이 섞일 수 있다). 사유와 길이만
            log.info(
                "reply rejected npc=%s attempt=%d reason=%s len=%d",
                npc.id,
                attempts,
                verdict.reason,
                len(reply),
            )
            # 다음 시도에는 걸린 이유에 맞는 짧은 지시를 덧붙인다 (같은 프롬프트로는 같은 실수가 잦다)
            nudge = RETRY_NUDGES.get(verdict.reason, _LEAK_NUDGE)
            if verdict.reason == "style":
                nudge = STYLE_NUDGES[npc.id]
            elif verdict.reason == "anachronism" and (word := modern_word(reply)):
                # 작은 모델은 '1999년에 없는 말'만으로는 어느 낱말인지 못 알아듣고 같은 말을 되풀이한다
                nudge += f" '{word}' 같은 말은 절대 다시 쓰지 않는다."
            elif verdict.reason == "leak_term" and (word := _echoed_term(reply, text, vctx)):
                # 플레이어가 먼저 꺼낸 낱말만 짚는다 (프롬프트에 새 정보를 넣지 않는다)
                nudge += f" '{word}' 얘기는 꺼내지 않는다. 그 낱말을 쓰지 않는다."
            prompt = [*messages, ChatMessage(role="system", content=nudge)]
            if key is not None and isinstance(self._provider, LLMGateway):
                self._provider.invalidate(key)  # 검증을 못 넘은 원문은 캐시에 남기지 않는다
        if spare is not None:
            if hint is not None:
                session.pending_hint = None
            self._report(session, npc, attempts, reasons, ok=True)
            return spare, attempts
        self.fallbacks += 1
        self._report(session, npc, attempts, reasons, ok=False)
        log.info("fallback npc=%s attempts=%d", npc.id, attempts)
        return chat_line(self._content, session, npc, text) or self.fallback_line(
            npc, session, text
        ), attempts

    async def reply(
        self, session: GameSession, channel: Channel, to: str | None, text: str
    ) -> AsyncIterator[SseEvent]:
        player = session.handle or "손님"
        if len(session.chat_log) >= CHAT_LOG_KEEP:  # 오래 열어 둔 세션도 기록이 끝없이 늘지 않게
            del session.chat_log[: len(session.chat_log) - CHAT_LOG_KEEP + 1]
        session.chat_log.append(ChatLine(player, text, channel, to))
        confessed = confession_answer(self._content, session, channel, to, text)
        if confessed:  # 고백에는 은하수가 정해진 말로만 답한다. 다른 사람은 끼어들지 않는다
            listener = self._content.characters[LISTENER]
            async for ev in self._emit(session, listener, channel, to, confessed, human=True):
                yield ev
            return
        thanks = self._awaited_answer(session, channel, to, text)
        if thanks is not None:  # 안부를 물은 사람이 대답을 받는다
            async for ev in self._emit(session, thanks[0], channel, to, [thanks[1]], human=True):
                yield ev
            return
        npc = self.choose_responder(session, channel, to, text)
        if npc is None:
            return  # 아무도 대답하지 않는 것도 정상 동작이다
        # 신뢰도는 코드 규칙으로만 바뀐다. 응답 생성 전에 반영해 이번 대답의 비밀 공개 조건에도 쓰인다
        intent = classify(text, has_clues=bool(session.clues))
        before = session.trust_of(npc.id, npc.trust_initial)
        after = session.memory_of(npc.id).apply(before, intent)
        if after != before:
            session.npc_trust[npc.id] = after
        if self._human is not None:
            serious = hurt_line(self._content, session, npc, text)
            if serious is not None:
                session.human.away_until.pop(npc.id, None)
                async for ev in self._emit(session, npc, channel, to, [serious], human=True):
                    yield ev
                return
            if is_meta(text):  # LLM에 넘기지 않는다. 인물로서 반응하거나 무시한다
                reply = self._human.meta_reply(npc, self._recent(session, npc))
                if reply is not None:
                    async for ev in self._emit(session, npc, channel, to, [reply], human=True):
                        yield ev
                return
            opening = self._first_words(session, channel)
            gate = Gate("reply") if opening else self._human.gate(session, npc, channel, text)
            # 이 동호회 얘기를 꺼냈고 할 말이 써 있으면 못 본 척하지 않는다 ("사진에 뒤에 사람 있는데")
            if gate.kind == "ignore" and (
                is_question(text) or loose_topics(text) or _to_the_table(channel, text)
            ):
                if written_line(self._content, session, npc, text) or unknown_line(
                    self._content, session, npc, text
                ):
                    gate = Gate("reply")
            session.human.owed.pop(npc.id, None)  # 새로 건 말이 먼저다
            waits = is_question(text) or "greeting" in small_talk(text)  # 인사도 받아 주기를 기다리는 말이다
            if gate.kind == "away" and waits and (channel == "whisper" or npc.called_in(text)):
                session.human.owed[npc.id] = OwedReply(session.night, channel, to, text)
            if gate.kind != "reply":
                if gate.line:
                    async for ev in self._emit(session, npc, channel, to, [gate.line], human=True):
                        yield ev
                return
        if channel in ("room", "offline"):
            session.human.greeted_night = _sitting(session, channel)
        mark = len(session.chat_log)
        ready = written_line(self._content, session, npc, text) if self._human is not None else None
        if ready is None and self._chat_first:
            ready = chat_line(self._content, session, npc, text)
        if ready is not None:  # 써 둔 대사가 있으면 모델을 부르지 않는다
            async for ev in self._emit(session, npc, channel, to, [ready], human=True):
                yield ev
        else:
            async for ev in self._speak(session, npc, channel, to, text, player):
                yield ev
        # 연쇄 반응: 단체방에서만, 한 턴에 한 번. 첫 발화 전체를 보고 이어 말할 사람을 고른다
        first = " ".join(line.text for line in session.chat_log[mark:] if line.speaker == npc.handle)
        if channel == "room" and first:
            here = [n for n in self.present_npcs(session) if not self._away(session, n)]
            public = [c for c in session.chat_log if c.channel != "whisper"]
            chain = (
                None
                if self._slow
                else self._group.pick_chain(here, Turn(npc, "primary", 0.0), first, text, public)
            )
            if chain is not None and self._chat_first:
                # 작은 모델은 남의 말을 이어받으면 자주 엉뚱해진다. 써 둔 대사가 있을 때만 끼어든다
                line = written_line(self._content, session, chain.npc, text)
                if line is not None:
                    async for ev in self._emit(session, chain.npc, channel, to, [line], human=True):
                        yield ev
            elif chain is not None:
                async for ev in self._speak(session, chain.npc, channel, to, first, npc.handle):
                    yield ev

    async def _speak(
        self,
        session: GameSession,
        npc: Character,
        channel: Channel,
        to: str | None,
        text: str,
        speaker: str,
    ) -> AsyncIterator[SseEvent]:
        yield NpcTypingEvent(handle=npc.handle, typing=True)
        place = session.place
        began = self._clock()
        with self._warmer.paused() if self._warmer else nullcontext():
            body, _ = await self.generate(session, npc, text, channel=channel, speaker=speaker)
        took = self._clock() - began
        self._pace = took if self._pace is None else 0.6 * self._pace + 0.4 * took
        if session.place != place:  # 그 사이 밤이나 장소가 바뀌었다. 지난 자리의 대답을 새 자리에 찍지 않는다
            yield NpcTypingEvent(handle=npc.handle, typing=False)
            return
        lines = self._human.shape(session, npc, body) if self._human else split_sentences(body) or [body]
        async for ev in self._emit(session, npc, channel, to, lines, human=False, typing_on=False):
            yield ev

    async def _emit(
        self,
        session: GameSession,
        npc: Character,
        channel: Channel,
        to: str | None,
        lines: list[str],
        *,
        human: bool,
        typing_on: bool = True,
    ) -> AsyncIterator[SseEvent]:
        """줄마다 입력 시간을 두고 내보낸다. human=True는 사람이 쓴 문장(비율 집계용)."""
        if typing_on:
            yield NpcTypingEvent(handle=npc.handle, typing=True)
        message_id = uuid.uuid4().hex[:12]
        date = session.npc_stamps.get(npc.id)
        place = session.place
        for i, line in enumerate(lines):
            if self._human:
                wait = self._human.typing_seconds(npc, line)
            else:
                wait = len(line) / self._cps if self._cps > 0 else 0.0
            if wait > 0:
                await self._sleep(wait)
            if session.place != place:
                break
            yield NpcMessageEvent(
                handle=npc.handle,
                channel=channel,
                message_id=f"{message_id}-{i}",
                chunk=line,
                done=True,
                # 그 사람의 시계만 다른 날에 멈춰 있다 (act3 ev_disk_found). 시각은 지금 게임 시각
                stamp=f"{date} {session.clock.now:%H:%M}" if date else None,
            )
            session.chat_log.append(ChatLine(npc.handle, line, channel, to))
            if human:
                session.human.human_chars += len(line)
            else:
                session.human.llm_chars += len(line)
        yield NpcTypingEvent(handle=npc.handle, typing=False)
