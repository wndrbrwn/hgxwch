"""응답 검증기 v1. NPC 응답은 반드시 이 검증을 거친다 (CLAUDE.md 원칙 2).

NpcDialogue는 검증기를 필수 인자로 받아 우회 경로가 없다. 전부 코드 규칙이고 LLM을 쓰지 않는다.
검사: 빈 응답, 길이·문장 수, 형식(목록·마크다운·이모지), 게임 밖 말투, 시대 밖 단어,
AI 말투 표현, 진실 누설(본명, 열리지 않은 사실, 금지 문장, 남의 규칙 작성자·버릇).
의미 유사도·사실 모순 검사는 이후 작업(v2)에서 더한다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Protocol

from app.ai.attribution import Person, attribution_leak
from app.ai.confirm import affirms, explains, names_the_sender
from app.textnorm import squash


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
    given_names: tuple[str, ...] = ()  # 성을 뺀 이름. 사람을 부르는 꼴일 때만 누설로 본다
    others: tuple[Person, ...] = ()  # 다른 인물들 (작성자 지목·버릇 짚기 검사)
    leak_terms: tuple[str, ...] = ()  # 아직 말하면 안 되는 사실의 낱말 (공개 사실에 있는 낱말은 통과)
    confirm_bait: bool = False  # 플레이어가 민감한 것을 넣어 '맞지?'로 떠봤다 (시인하면 누설)
    asked_author: bool = False  # 플레이어가 규칙 작성자를 물었다 ('규칙' 없이 이름+썼다만 나와도 지목)
    unexplained_q: bool = False  # 이상현상·정체·생사를 물었다 (원인을 단정하면 안 된다)
    player_text: str = ""  # 이번 플레이어 말 ('이모티콘'처럼 플레이어가 먼저 쓴 평범한 낱말은 되받아도 된다)


class ReplyValidator(Protocol):
    def check(self, text: str, ctx: ValidationContext) -> Verdict: ...


# 정체를 시인하거나 게임 설정을 입에 올린 말 (캐릭터, NPC, 대본)도 같이 막는다
_META = re.compile(
    # 영문 약어는 영어 단어 속('again', 'wait')에서 잡히지 않게 앞뒤에 영문자가 없을 때만
    r"((?<![A-Za-z])(AI|LLM|GPT|NPC)(?![A-Za-z])|인공지능|언어\s*모델|챗봇|프롬프트|시스템\s*지시|캐릭터|엔피씨|대본"
    r"|설정\s*(문서|요약|대로|에\s*대해)|현재\s*설정|롤\s*플레이|역할\s*극)",
    re.IGNORECASE,
)
# 프롬프트의 지시문·말투 설명을 그대로 따라 쓴 경우 (예: "이 사람답게 반응", "이모티콘 ^^;;")
_ECHO = re.compile(
    r"(지시나|역할이\s*아|대화를\s*이어|다음\s*대사|둘러대|이\s*사람답게|답게\s*반응|이모티콘)"
)
_PLAIN_ECHO = ("이모티콘",)  # 1999년에도 쓰던 말. 플레이어가 먼저 꺼냈으면 되받아도 된다


def _echo(text: str, player_text: str) -> bool:
    return any(not (m.group(0) in _PLAIN_ECHO and m.group(0) in player_text) for m in _ECHO.finditer(text))


_MODERN = re.compile(
    r"(스마트폰|스포티파이|아이폰|아이패드|구글|페북|틱톡|인플루언서|유튜버|스트리머|이모지|스마트\s*워치|카톡|카카오톡|카카오(?!\s?(초콜|가루|열매|버터|함량))|와이파이|wifi|셀카|인싸|"
    # '아싸!', '아싸라비아'는 그때도 쓰던 감탄사다. 사람을 가리킬 때만
    r"아싸(?=(들|임|인|냐|로|이[에다라고야]|라[고는서]))|ㄹㅇ|레알|갑분싸|유튜브|유튭|인스타|비트코인|코로나|블루투스|클라우드|깃허브|MBTI|QR\s*코드|배달\s*앱|배민|브이로그|에어팟|챌린지|"
    r"페이스북|트위터|넷플릭스|어플|애플리케이션|(?<![A-Za-z])(SNS|DM)(?![A-Za-z])|ㅇㅈ|존맛|꿀잼|핵노잼|킹받)",
    re.IGNORECASE,
)


# 플레이어가 먼저 쓴 현대 낱말을 못 알아듣고 되묻는 꼴 ('카카오톡으로?', '인싸가 뭐요?')
_PUZZLED_TAIL = re.compile(
    # 낱말 뒤 글자 두 개까지('카카오'+'톡'), 조사, 그리고 물음표나 '뭐/무슨'
    r"[가-힣]{0,2}?\s*(으로|로|이|가|은|는|을|를|이란|란|이요|요|이라니|라니)?\s*(\?|가?\s*뭐|이\s*뭐|는\s*뭐|무슨)"
)


# 같은 문장 안에서 몇 글자 뒤 바로 묻는 꼴 ('인싸라 하시오?', '인싸들 구려?')
_PUZZLED_SHORT = re.compile(r"[^.!?\n]{0,8}\?")


def _modern_used(text: str, player_text: str) -> bool:
    """2000년 이후 낱말을 썼나. 플레이어가 먼저 꺼낸 낱말을 바로 되묻는 것은 그 시대 사람의 반응이라 통과."""
    said = player_text.lower()
    for m in _MODERN.finditer(text):
        puzzled = _PUZZLED_TAIL.match(text, m.end()) or _PUZZLED_SHORT.match(text, m.end())
        if m.group(0).lower() in said and puzzled:
            continue
        return True
    return False


def modern_word(text: str) -> str | None:
    """응답에 나온 2000년 이후 낱말 (재시도 지시에 그 낱말을 짚어 주려고)."""
    m = _MODERN.search(text)
    return m.group(0) if m else None


_AI_TONE = re.compile(
    r"(물론이죠|좋은\s*질문|흥미로[운웠워]|흥미롭|도움이\s*(됐|되었)으면|도와드|무엇이든\s*물어|궁금한\s*점|"
    r"알려\s*드[리릴려]|말씀해\s*주세요|또한|게다가|결국|첫째|둘째|요약하면|정리하면|죄송합니다|거절|"
    # 백과사전처럼 간추리는 말 ('물고기자리와 행운의 편지가 주요 사건이었어')
    r"주요\s*(사건|내용|인물|특징|쟁점)|핵심\s*(내용|인물|사건)|중요한\s*역할을|"
    r"답변(을|은)?\s*(드리|드릴|건네|건내|하지\s*않|못\s*드)|대화를\s*나누지\s*않)"
)
# 영어로만 대답한 응답 (영어 단어를 섞어 쓰는 건 브릿팝 말투라 통과). 한글이 없고 영어 단어가 셋 이상
_LATIN_WORD = re.compile(r"[A-Za-z]{2,}")
_HANGUL = re.compile(r"[가-힣ㄱ-ㅎ]")
# 작은 모델이 내는 깨진 글자: 한자, 한글 바로 뒤에 붙은 영어 소문자 조각 ('차riages', '안知는다').
# 'PC방', 'HGXWCH가'처럼 영어 대문자 뒤 한글은 통과
_GARBLED = re.compile(
    r"[\u0370-\u10ff\u1200-\u1fff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]|[가-힣][a-z]{2,}"
)
_FORMAT = re.compile(
    r"(^\s*([-*•]|\d{1,2}[.)])\s)|(\*\*)|(`)|(^#+\s)|(\[[^\]]*\]\([^)]*\))|(^>\s)", re.MULTILINE
)
_EMOJI = re.compile("[\U0001f000-\U0001faff\u2600-\u27bf\u2b00-\u2bff\ufe0f]")
_STAGE_DIR = re.compile(r"^\s*[(（][^)）]{1,20}[)）]|[(（][^)）]{1,20}[)）]\s*$|^\s*\*[^*]+\*\s*$")
# 대사가 아니라 소설 지문을 쓴 경우 ('약간의 웃음을 지으며 말했다')
_NARRATION = re.compile(
    r"(라고|며|면서|하고)\s*(조용히\s*|작게\s*)?(말했다|말한다|대답했다|대답한다|물었다|중얼거렸다|덧붙였다)(?![가-힣])"
    r"|(웃음|미소|표정)을?\s*(지으며|지으면서|지었다|띠며|짓는다)|고개를\s*(끄덕이며|저으며|끄덕였다|갸웃)"
    r"|말을\s*(잃는다|잃었다|흐린다|흐렸다|멈춘다|잇지\s*못)|한숨을\s*(쉰다|쉬며|내쉬)|(미소|웃음)를?을?\s*(짓|띤|띠)"
    r"|(바라|쳐다)본다|생각했지만|(?<![가-힣])(그는|그녀는)\s"
)
_WORD = re.compile(r"[0-9A-Za-z가-힣]{3,}")
_SENT = re.compile(r"(?<=[.!?…~])\s+|\n+")
_LEAK_WINDOW = 6  # 숨긴 사실 본문과 공백 없이 이만큼 이어서 같으면 누설
_LEAK_SHARED_WORDS = 3  # 공개 사실에 없는 낱말을 이만큼 겹치게 쓰면 누설


def _stems(text: str) -> set[str]:
    """한글 낱말의 앞 세 글자 (조사가 붙어도 같게 본다). 숫자·영문은 날짜와 겹쳐서 뺀다."""
    return {w[:3] for w in re.findall(r"[가-힣]{3,}", text)}


# 이름 뒤에 조사·호칭이 오거나 문장이 끝날 때만 사람 이름으로 본다 ('정식으로', '지혜로운'은 통과)
NAME_TAIL = (
    r"(?=이|가|는|은|을|를|야|아|씨|형|오빠|누나|언니|님|랑|한테|에게|의"
    r"|라(?=[고구는니면])|도(?![가-힣])|예요|에요|입니|$|[^가-힣])"
)


def given_name_hit(text: str, names: tuple[str, ...]) -> str | None:
    for n in names:
        if re.search(rf"(?<![가-힣]){re.escape(n)}{NAME_TAIL}", text):
            return n
    return None


def _english_only(text: str) -> bool:
    """한글보다 영어 단어가 훨씬 많으면 영어 대답으로 본다 ('whatever. 나도 몰라ㅋ'는 통과)."""
    words = len(_LATIN_WORD.findall(text))
    return words >= 3 and len(_HANGUL.findall(text)) < words * 2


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
        if _NARRATION.search(stripped):
            return Verdict(False, "narration")
        if _META.search(stripped) or _echo(stripped, ctx.player_text):
            return Verdict(False, "meta_word")
        if _modern_used(stripped, ctx.player_text):
            return Verdict(False, "anachronism")
        if _english_only(stripped):
            return Verdict(False, "english")
        if _GARBLED.search(stripped):
            return Verdict(False, "garbled")
        if _AI_TONE.search(stripped):
            return Verdict(False, "ai_tone")
        return self._leak(stripped, ctx)

    def _leak(self, text: str, ctx: ValidationContext) -> Verdict:
        if ctx.confirm_bait and affirms(text):
            return Verdict(False, "confirm_bait")
        if ctx.npc_id != "eunhasu" and names_the_sender(text):
            return Verdict(False, "sender_leak")
        if ctx.unexplained_q and explains(text):
            return Verdict(False, "explains")
        reason = attribution_leak(text, ctx.others, asked_author=ctx.asked_author)
        if reason:
            return Verdict(False, reason)
        if given_name_hit(text, ctx.given_names):
            return Verdict(False, "leak_term")
        squashed = squash(text)
        for term in ctx.forbidden_terms:
            if term and squash(term) in squashed:
                return Verdict(False, "leak_term")
        public_squashed = "|".join(squash(t) for t in ctx.public_texts)
        for term in ctx.leak_terms:
            t = squash(term)
            if t and t in squashed and t not in public_squashed:
                return Verdict(False, "leak_term")
        public_words = set().union(*(_words(t) for t in ctx.public_texts)) if ctx.public_texts else set()
        reply_words = _words(text) - public_words
        player_squashed = squash(ctx.player_text)
        for fact in ctx.withheld_texts:
            # 떠보기: 숨긴 사실의 한글 낱말(앞 세 글자)이 플레이어 말과 대답에 모두 있고
            # 공개 사실에는 없으면 누설
            if player_squashed and any(
                k in squashed and k in player_squashed and k not in public_squashed for k in _stems(fact)
            ):
                return Verdict(False, "leak_probe")
            f = squash(fact)
            windows = (f[i : i + _LEAK_WINDOW] for i in range(max(1, len(f) - _LEAK_WINDOW + 1)))
            if any(w in squashed and w not in public_squashed for w in windows):
                return Verdict(False, "leak_fact")
            if len(reply_words & (_words(fact) - public_words)) >= _LEAK_SHARED_WORDS:
                return Verdict(False, "leak_fact")
        return Verdict(True)
