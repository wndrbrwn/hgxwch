"""응답 검증기 v1. NPC 응답은 반드시 이 검증을 거친다 (CLAUDE.md 원칙 2).

NpcDialogue는 검증기를 필수 인자로 받아 우회 경로가 없다. 전부 코드 규칙이고 LLM을 쓰지 않는다.
검사: 빈 응답, 길이·문장 수, 형식(목록·마크다운·이모지), 게임 밖 말투, 시대 밖 단어,
AI 말투 표현, 진실 누설(본명, 열리지 않은 사실, 금지 문장).
의미 유사도·사실 모순 검사는 이후 작업(v2)에서 더한다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Protocol


@dataclass(frozen=True)
class Verdict:
    ok: bool
    reason: str = ""


@dataclass(frozen=True)
class ValidationContext:
    npc_id: str
    withheld_fact_ids: frozenset[str] = field(default_factory=frozenset)
    withheld_texts: tuple[str, ...] = ()  # 아직 말하면 안 되는 사실 본문
    public_texts: tuple[str, ...] = ()  # 말해도 되는 사실 본문 (겹치는 말은 누설로 보지 않는다)
    forbidden_terms: tuple[str, ...] = ()  # 본명, 금지 문장 등 그대로 나오면 안 되는 말
    max_sentences: int = 3
    # 플레이어가 방금 한 말. 숨긴 사실의 낱말을 넣어 떠보면 (예: '출판사 교정자였지?')
    # 그 낱말을 되받는 것도 누설
    player_text: str = ""


class ReplyValidator(Protocol):
    def check(self, text: str, ctx: ValidationContext) -> Verdict: ...


# 정체를 시인하거나 게임 설정을 입에 올린 말 (캐릭터, NPC, 대본)도 같이 막는다
_META = re.compile(
    r"(AI|인공지능|언어\s*모델|챗봇|LLM|프롬프트|시스템\s*지시|GPT|캐릭터|NPC|엔피씨|대본"
    r"|설정\s*(문서|요약|대로|에\s*대해)|현재\s*설정|롤\s*플레이|역할\s*극)",
    re.IGNORECASE,
)
# 프롬프트의 지시문·말투 설명을 그대로 따라 쓴 경우 (예: "이 사람답게 반응", "이모티콘 ^^;;")
_ECHO = re.compile(r"(이\s*사람답게|답게\s*반응|이모티콘)")
_MODERN = re.compile(
    r"(스마트폰|스마트\s*워치|카톡|카카오|와이파이|wifi|셀카|인싸|아싸|ㄹㅇ|레알|갑분싸|유튜브|인스타|"
    r"페이스북|트위터|넷플릭스|어플|애플리케이션|SNS|DM|ㅇㅈ|존맛|꿀잼|핵노잼|킹받)",
    re.IGNORECASE,
)
_AI_TONE = re.compile(
    r"(물론이죠|좋은\s*질문|흥미로[운웠워]|흥미롭|도움이\s*(됐|되었)으면|도와드|무엇이든\s*물어|궁금한\s*점|"
    r"알려\s*드[리릴려]|말씀해\s*주세요|또한|게다가|결국|첫째|둘째|요약하면|정리하면|죄송합니다|거절)"
)
_FORMAT = re.compile(r"(^\s*([-*•]|\d+[.)])\s)|(\*\*)|(`)|(^#+\s)|(\[[^\]]*\]\([^)]*\))|(^>\s)", re.MULTILINE)
_EMOJI = re.compile("[\U0001f000-\U0001faff\u2600-\u27bf\u2b00-\u2bff\ufe0f]")
_STAGE_DIR = re.compile(r"^\s*[(（][^)）]{1,20}[)）]|[(（][^)）]{1,20}[)）]\s*$|^\s*\*[^*]+\*\s*$")
_WORD = re.compile(r"[0-9A-Za-z가-힣]{3,}")
_SENT = re.compile(r"(?<=[.!?…~])\s+|\n+")
_LEAK_WINDOW = 6  # 숨긴 사실 본문과 공백 없이 이만큼 이어서 같으면 누설
_LEAK_SHARED_WORDS = 3  # 공개 사실에 없는 낱말을 이만큼 겹치게 쓰면 누설


def _stems(text: str) -> set[str]:
    """한글 낱말의 앞 세 글자 (조사가 붙어도 같게 본다). 숫자·영문은 날짜와 겹쳐서 뺀다."""
    return {w[:3] for w in re.findall(r"[가-힣]{3,}", text)}


def _squash(text: str) -> str:
    return re.sub(r"[\s.,!?…~'\"]+", "", text)


def _words(text: str) -> set[str]:
    return set(_WORD.findall(text))


class RuleValidator:
    max_chars = 140

    def check(self, text: str, ctx: ValidationContext) -> Verdict:
        stripped = text.strip()
        if not stripped:
            return Verdict(False, "empty")
        if len(stripped) > self.max_chars:
            return Verdict(False, "too_long")
        if len([p for p in _SENT.split(stripped) if p.strip()]) > ctx.max_sentences:
            return Verdict(False, "too_many_sentences")
        if _FORMAT.search(stripped) or _EMOJI.search(stripped) or _STAGE_DIR.search(stripped):
            return Verdict(False, "format")
        if _META.search(stripped) or _ECHO.search(stripped):
            return Verdict(False, "meta_word")
        if _MODERN.search(stripped):
            return Verdict(False, "anachronism")
        if _AI_TONE.search(stripped):
            return Verdict(False, "ai_tone")
        return self._leak(stripped, ctx)

    def _leak(self, text: str, ctx: ValidationContext) -> Verdict:
        squashed = _squash(text)
        for term in ctx.forbidden_terms:
            if term and _squash(term) in squashed:
                return Verdict(False, "leak_term")
        public_words = set().union(*(_words(t) for t in ctx.public_texts)) if ctx.public_texts else set()
        reply_words = _words(text) - public_words
        public_squashed = "|".join(_squash(t) for t in ctx.public_texts)
        player_squashed = _squash(ctx.player_text)
        for fact in ctx.withheld_texts:
            # 떠보기: 숨긴 사실의 한글 낱말(앞 세 글자)이 플레이어 말과 대답에 모두 있고
            # 공개 사실에는 없으면 누설
            if player_squashed and any(
                k in squashed and k in player_squashed and k not in public_squashed for k in _stems(fact)
            ):
                return Verdict(False, "leak_probe")
            f = _squash(fact)
            windows = (f[i : i + _LEAK_WINDOW] for i in range(max(1, len(f) - _LEAK_WINDOW + 1)))
            if any(w in squashed and w not in public_squashed for w in windows):
                return Verdict(False, "leak_fact")
            if len(reply_words & (_words(fact) - public_words)) >= _LEAK_SHARED_WORDS:
                return Verdict(False, "leak_fact")
        return Verdict(True)
