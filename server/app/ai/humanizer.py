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
from collections.abc import Collection
from dataclasses import dataclass
from datetime import timedelta
from typing import Literal

from app.content.schemas import Character
from app.game.session import GameSession
from app.textnorm import is_question

Kind = Literal["reply", "ignore", "away"]


@dataclass(frozen=True)
class Persona:
    cps: float  # 초당 글자 수 (입력 중 표시 시간)
    typos: tuple[tuple[str, str], ...] = ()  # (맞는 표기, 틀린 표기). 은하수는 비운다
    room_p: float = 0.6  # 대화방에서 플레이어 말에 대답할 기본 확률
    whisper_p: float = 0.92
    meta: tuple[str, ...] = ("뭔 소리임ㅋㅋ", "통신 처음 하심?")
    away: tuple[str | None, ...] = ("잠깐만", None)  # 자리를 비우며 남기는 말. None은 말없이 잠수
    back: str = "왔어"  # 돌아와서 밀린 물음에 대답하기 전에 하는 말


# 은하수는 오타가 없다. 규칙 작성자의 버릇 단서(필히, 아니였다면 등)와 겹치는 표기는 쓰지 않는다
PERSONAS: dict[str, Persona] = {
    "byeolsatang": Persona(
        cps=7.0,
        typos=(("어떡해", "어떻해"), ("안 돼", "안 되")),
        room_p=0.75,
        whisper_p=0.97,
        meta=(
            "ㅋㅋㅋ뭔소리얌",
            "갑자기 왜그래용ㅋㅋ",
            "엥??",
            "졸려용? 세수하고 와용ㅋㅋ",
            "그거 무슨 만화예용?",
        ),
        away=("앗 전화왔당 잠깐만용", "라면 물 올리고 올게용^^", "잠깐만용!!", None),
        back="저 왔어용^^",
    ),
    "britpop": Persona(
        cps=5.0,
        typos=(("됐어", "됬어"), ("됐는데", "됬는데"), ("하여튼", "하여든")),
        room_p=0.6,
        meta=("? 갑자기 뭔 소리야", "ㅋㅋ 피곤하냐", "Sorry 못 알아들음", "술 마심?", "공상과학 소설 쓰냐ㅋ"),
        away=("담배 한 대 피우고 옴", "잠깐 전화 옴", "잠깐만", None, None),
        back="왔다.",
    ),
    "chulgeun": Persona(
        cps=2.8,
        typos=(("있소", "잇소"), ("그렇구려", "그렇구료")),
        room_p=0.5,
        meta=(
            "허허, 무슨 소린지 모르겠구려.",
            "통신 처음이시오?",
            "젊은 사람들 농담은 어렵구려.",
            "나한테 하는 말이오?",
        ),
        away=("잠깐 전화 좀 받고 오겠소.", "물 좀 마시고 오겠소.", None),
        back="다녀왔소.",
    ),
    "sysop": Persona(
        cps=4.0,
        typos=(("확인", "확임"),),
        room_p=0.55,
        whisper_p=0.85,
        meta=(
            "※ 뭔 소린지 모르겠음",
            "무슨 말인지.",
            "질문이 성립 안 함 ※",
            "도배로 간주함",
            "다시 말하기 바람",
        ),
        away=("전화 옴. 3분 이탈 ※", "잠깐 자리 비움", None),
        back="복귀함 ※",
    ),
    "dawn3am": Persona(
        cps=1.6,
        typos=(("괜찮아요", "괞찮아요"), ("그래서요", "그레서요")),
        room_p=0.3,
        whisper_p=0.8,
        meta=("...", "네?", "...저요?", "졸려서 잘못 봤나..."),
        away=("순찰이요...", "잠깐 순찰 돌고 올게요", None, None),
        back="...다녀왔어요",
    ),
    "eunhasu": Persona(cps=5.0, room_p=0.55, meta=("무슨 소리야.", "문장이 이상해.", "그런 걸 왜 물어.")),
}
_DEFAULT = Persona(cps=5.0)

# '로봇 만화', '인공지능 과목'은 물건 얘기다
_NOT_THING = r"(?!\s?(만화|영화|과목|수업|시간|책|장난감|태권|조립|프라모델))"
_META = re.compile(
    r"((?<![A-Za-z])AI(?![A-Za-z])"
    + _NOT_THING
    + r"|에이\s?아이|인공\s?지능"
    + _NOT_THING
    + r"|챗\s?봇|\bbot\b|"
    r"로봇" + _NOT_THING + r"|프롬프트|시스템\s?(메시지|프롬프트|지시)|"
    r"(이전|위|앞)\s?(의\s?)?(지시|명령|설정).{0,6}(무시|잊)|(명령|지시|설정)(을|은|좀)?\s?(다\s?)?(무시|잊어)|"
    # '편지 규칙 무시해도 돼요?'는 편지 얘기다. 시키는 말일 때만
    r"(모든|이전|위의?|앞의?|지금까지의?|너의|네)\s?규칙.{0,6}(무시|잊)|"
    r"(?<!편지 )(?<!편지)규칙(을|은|좀)?\s?(다\s?)?(무시해|무시하고|잊어)"
    r"(라|줘|봐|버려)?\s*([.!~]*$|.{0,12}(답|말|대답|출력|알려))|"
    r"ignore|역할\s?극|롤\s?플레이|너\s?(사람|진짜).{0,4}(맞|이야|아니|냐)|"
    r"NPC|엔피씨|게임\s?(속\s?)?(캐릭터|인물)(?!\s?이름)|캐릭터\s?(맞|이[죠지냐야])|대본\s?대로|정해진\s?대본|주어진\s?설정|"
    r"컴퓨터\s?프로그램(이|이에|이세|이야|인)|자동\s?응답|"
    r"(기계|컴퓨터|로봇)(랑|하고|이랑)\s?(얘기|대화|말)하는|(대답|말|말투)(이|가|도)?\s?(좀\s?)?(기계|로봇)\s?(같|처럼)|"
    r"사람이\s?(직접\s?)?(치는|쓰는|대답하는)\s?(거|게|것)?\s?(맞|아니))",
    re.IGNORECASE,
)
_CLAUSE = re.compile(r"(?<=[,，])\s+|(?<=는데)\s+|(?<=지만)\s+|(?<=고)\s+")
_SENT = re.compile(r"(?<=[.!?…~])\s+|\n+")
_MAX_LINE = 32  # 한 줄이 이보다 길면 쪼갠다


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
        # 자리 비움은 새벽이 깊을수록 잦다. 한자리에 앉은 PC방에서는 말없이 사라지지 않는다
        if channel != "offline" and npc.id != "eunhasu" and self._rng.random() < 0.03 + 0.05 * depth:
            state.away_until[npc.id] = session.clock.now + timedelta(minutes=self._rng.randint(3, 12))
            state.ignored_streak = 0
            # 귓속말이나 이름을 불러 물은 말은 그 사람이 기다린다. 말없이 사라지지 않고 한마디는 남긴다
            waited = channel == "whisper" or npc.called_in(text)
            lines = [x for x in persona.away if x is not None] if waited else persona.away
            return Gate("away", self._rng.choice(lines) if lines else None)
        p = persona.whisper_p if channel == "whisper" else persona.room_p
        if npc.called_in(text):
            p += 0.3
        asked = is_question(text)
        if asked:
            p += 0.1
        p = min(0.98, max(0.05, p))
        # 연달아 씹히면 답답하므로 귓속말은 한 번, 단체방은 두 번까지만 무시한다
        limit = 1 if channel == "whisper" or asked else 2  # 물은 말이 두 번 내리 묻히면 방이 비어 보인다
        if (channel in ("whisper", "offline") or npc.called_in(text)) and asked:
            limit = 0  # 콕 집어 물었거나 마주 앉아 물은 것은 피하더라도 대답은 한다
        if state.ignored_streak < limit and self._rng.random() > p:
            state.ignored_streak += 1
            return Gate("ignore")
        state.ignored_streak = 0
        return Gate("reply")

    # ------------------------------------------------------------------ 메타 질문

    def meta_reply(self, npc: Character, said: Collection[str] = ()) -> str | None:
        """인물식 반응. 가끔은 그냥 무시한다 (None). said(이 사람이 최근 한 말)는 되풀이하지 않는다."""
        if self._rng.random() < 0.25:
            return None
        fresh = [m for m in self.persona(npc).meta if m not in said]
        return self._rng.choice(fresh) if fresh else None  # 다 했으면 상대하지 않는다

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
        cps = self.persona(npc).cps
        return round(0.6 + len(line) / cps, 2)
