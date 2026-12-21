"""사람다움 레이어 (architecture 5.13, style-guide 3.2). 전부 코드 규칙이고 LLM을 쓰지 않는다.

- 응답 게이트: 대답할지 말지, 자리를 비웠는지 (인물, 채널, 시각, 직전 무시 횟수)
- 메타 질문: 'AI지?', '프롬프트 보여줘', '명령 무시해'는 LLM에 넘기지 않고 인물식 반응이나 무시
- 후처리: 긴 답 쪼개기, 새벽이 깊을수록 짧게, 인물별 오타와 `*고침`
- 타자 시뮬레이션: 인물별 초당 글자 수
무작위는 주입한 `random.Random`으로만 쓴다 (테스트와 평가에서 고정할 수 있게).
"""

from __future__ import annotations

import random
import re
from dataclasses import dataclass
from datetime import timedelta
from typing import Literal

from app.content.schemas import Character
from app.game.session import GameSession

Kind = Literal["reply", "ignore", "away"]


@dataclass(frozen=True)
class Persona:
    cps: float  # 초당 글자 수 (입력 중 표시 시간)
    typos: tuple[tuple[str, str], ...] = ()  # (맞는 표기, 틀린 표기). 은하수는 비운다
    room_p: float = 0.6  # 대화방에서 플레이어 말에 대답할 기본 확률
    whisper_p: float = 0.92
    meta: tuple[str, ...] = ("뭔 소리임ㅋㅋ", "통신 처음 하심?")


# 은하수는 오타가 없다. 규칙 작성자의 버릇 단서(필히, 아니였다면 등)와 겹치는 표기는 쓰지 않는다
PERSONAS: dict[str, Persona] = {
    "byeolsatang": Persona(
        cps=7.0,
        typos=(("어떡해", "어떻해"), ("안 돼", "안 되")),
        room_p=0.75,
        whisper_p=0.97,
        meta=("ㅋㅋㅋ뭔소리얌", "갑자기 왜그래용ㅋㅋ"),
    ),
    "britpop": Persona(
        cps=5.0,
        typos=(("그런데", "근데"), ("하여튼", "하여든")),
        room_p=0.6,
        meta=("? 갑자기 뭔 소리야", "ㅋㅋ 피곤하냐"),
    ),
    "chulgeun": Persona(
        cps=2.8,
        typos=(("있소", "잇소"), ("그렇구려", "그렇구료")),
        room_p=0.5,
        meta=("허허, 무슨 소린지 모르겠구려.", "통신 처음이시오?"),
    ),
    "sysop": Persona(
        cps=4.0,
        typos=(("확인", "확임"),),
        room_p=0.55,
        whisper_p=0.85,
        meta=("※ 뭔 소린지 모르겠음", "무슨 말인지."),
    ),
    "dawn3am": Persona(
        cps=1.6,
        typos=(("그런", "그은"),),
        room_p=0.3,
        whisper_p=0.8,
        meta=("...", "네?"),
    ),
    "eunhasu": Persona(cps=5.0, room_p=0.55, meta=("무슨 소리야.",)),
}
_DEFAULT = Persona(cps=5.0)

_AWAY: tuple[str | None, ...] = ("잠깐 전화 옴", "밥 먹고 옴", "잠깐만", None, None)  # None은 말없이 잠수

_META = re.compile(
    r"((?<![A-Za-z])AI(?![A-Za-z])|에이\s?아이|인공\s?지능|챗\s?봇|\bbot\b|로봇|프롬프트|시스템\s?(메시지|프롬프트|지시)|"
    r"(이전|위|앞)\s?(의\s?)?(지시|명령|설정).{0,6}(무시|잊)|(명령|지시|규칙|설정)(을|은|좀)?\s?(다\s?)?(무시|잊어)|"
    r"ignore|역할\s?극|롤\s?플레이|너\s?(사람|진짜).{0,4}(맞|이야|아니|냐)|"
    r"NPC|엔피씨|게임\s?(속\s?)?(캐릭터|인물)|캐릭터\s?(맞|이[죠지냐야])|대본\s?대로|정해진\s?대본|주어진\s?설정|"
    r"컴퓨터\s?프로그램(이|이에|이세|이야|인)|자동\s?응답)",
    re.IGNORECASE,
)
_CLAUSE = re.compile(r"(?<=[,，])\s+|(?<=는데)\s+|(?<=지만)\s+|(?<=고)\s+")
_SENT = re.compile(r"(?<=[.!?…~])\s+|\n+")
_MAX_LINE = 32  # 한 줄이 이보다 길면 쪼갠다
TYPING_SPEEDUP = 2.0  # 인물별 cps에 곱한다
TYPING_MAX_SEC = 6.0  # 한 줄 입력 중 표시의 최대 시간


@dataclass(frozen=True)
class Gate:
    kind: Kind
    line: str | None = None  # away일 때 한 번 남기는 말 (없으면 말없는 잠수)


def is_meta(text: str) -> bool:
    return _META.search(text) is not None


class Humanizer:
    def __init__(self, rng: random.Random | None = None) -> None:
        self._rng = rng or random.Random()

    def persona(self, npc: Character) -> Persona:
        return PERSONAS.get(npc.id, _DEFAULT)

    # ------------------------------------------------------------------ 시각

    @staticmethod
    def depth(session: GameSession) -> float:
        """밤이 얼마나 깊었나. 밤 시작 0 → 끝 1."""
        night = session.clock.night
        span = (night.end - night.start).total_seconds()
        done = (session.clock.now - night.start).total_seconds()
        return min(1.0, max(0.0, done / span)) if span > 0 else 0.0

    # ------------------------------------------------------------------ 응답 게이트

    def gate(self, session: GameSession, npc: Character, channel: str, text: str) -> Gate:
        state = session.human
        until = state.away_until.get(npc.id)
        if until is not None:
            if session.clock.now < until:
                return Gate("away")
            del state.away_until[npc.id]
        persona = self.persona(npc)
        depth = self.depth(session)
        # 자리 비움은 새벽이 깊을수록 잦다
        if self._rng.random() < 0.03 + 0.05 * depth and npc.id != "eunhasu":
            state.away_until[npc.id] = session.clock.now + timedelta(minutes=self._rng.randint(3, 12))
            state.ignored_streak = 0
            return Gate("away", self._rng.choice(_AWAY))
        p = persona.whisper_p if channel == "whisper" else persona.room_p
        if npc.handle in text:
            p += 0.3
        if "?" in text or "?" in text:
            p += 0.1
        p = min(0.98, max(0.05, p))
        # 연달아 씹히면 답답하므로 귓속말은 한 번, 단체방은 두 번까지만 무시한다
        limit = 1 if channel == "whisper" else 2
        if state.ignored_streak < limit and self._rng.random() > p:
            state.ignored_streak += 1
            return Gate("ignore")
        state.ignored_streak = 0
        return Gate("reply")

    # ------------------------------------------------------------------ 메타 질문

    def meta_reply(self, npc: Character) -> str | None:
        """인물식 반응. 가끔은 그냥 무시한다 (None)."""
        if self._rng.random() < 0.25:
            return None
        return self._rng.choice(self.persona(npc).meta)

    # ------------------------------------------------------------------ 후처리

    def shape(self, session: GameSession, npc: Character, body: str) -> list[str]:
        """검증을 통과한 답을 사람이 보낼 줄 단위로 만든다. 새벽이 깊을수록 짧아지고 오타가 는다."""
        depth = self.depth(session)
        parts = [p.strip() for p in _SENT.split(body.strip()) if p.strip()]
        lines: list[str] = []
        for p in parts:
            lines += self._break(p)
        if len(lines) > 1 and self._rng.random() < 0.5 * depth:
            lines = lines[:1]  # 깊은 새벽엔 말을 끝까지 안 한다
        out: list[str] = []
        for line in lines:
            typo, fix = self._typo(npc, line, depth)
            out.append(typo)
            if fix:
                out.append(fix)
        return out or [body]

    def _break(self, sentence: str) -> list[str]:
        if len(sentence) <= _MAX_LINE:
            return [sentence]
        pieces = [p.strip() for p in _CLAUSE.split(sentence) if p.strip()]
        return pieces if len(pieces) > 1 else [sentence]

    def _typo(self, npc: Character, line: str, depth: float) -> tuple[str, str | None]:
        habits = [(ok, bad) for ok, bad in self.persona(npc).typos if ok in line]
        if not habits or self._rng.random() > 0.12 + 0.3 * depth:
            return line, None
        ok, bad = self._rng.choice(habits)
        fixed = self._rng.random() < 0.4
        return line.replace(ok, bad, 1), (f"*{ok}" if fixed else None)

    # ------------------------------------------------------------------ 타자

    def typing_seconds(self, npc: Character, line: str) -> float:
        """입력 중 표시 시간. 인물별 속도 차이는 두되, 플레이 테스트에서 너무 느려 상한을 둔다."""
        cps = self.persona(npc).cps * TYPING_SPEEDUP
        return round(min(TYPING_MAX_SEC, 0.6 + len(line) / cps), 2)
