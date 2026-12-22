"""판정용 글자 정리. 화면에 보내는 글은 바꾸지 않고, 비교할 때만 쓴다."""

from __future__ import annotations

import re
import unicodedata

_SYMBOLS = re.compile(r"[\W_]+")


def nfkc(text: str) -> str:
    """전각·호환 문자(０１０, ＨＧＸ)를 보통 문자로 바꾼다.

    한글 호환 자모(ㅋㅋ, ㅅㅂ)는 NFKC가 조합용 자모로 바꿔 버리므로 그대로 둔다.
    """
    return "".join(c if "\u3130" <= c <= "\u318f" else unicodedata.normalize("NFKC", c) for c in text)


def squash(text: str) -> str:
    """공백·문장부호·기호·제로폭 문자를 빼고 소문자로 ('윤·상·우', 'ｈｇｘ'도 같은 꼴이 된다)."""
    return _SYMBOLS.sub("", nfkc(text)).casefold()


# 채팅에서는 물음표를 자주 뺀다 ('로그 왜 지웠어요'). 묻는 낱말이나 묻는 말끝이면 질문으로 본다
_ASK_WORD = re.compile(
    r"(^|\s)(왜(?!냐)|누가|누구|어디|언제|어떻게|어떤|어때|어땠|무슨|얼마|뭘|뭔"
    r"|몇\s*(시|명|번|살|개|통|장)|뭐(예|에|야|죠|지|해|하|임|길|가|였|라|\s*(봤|했|먹|마셨|들었|샀|썼|보)))"
)
# '추우니까', '먼저 가요'는 묻는 말이 아니다
_ASK_END = re.compile(
    r"(까요|[ㄱ-힣](나요|냐|냐고)|[습입합됩갑십랍]니까|[은는인한]가요|(갈|할|볼|될|일)까"
    r"|(있|없|했|됐|갔|왔|봤|알|하|되)(니|나)|[다라]면서요?|[다라]며요?)$"
)
_TAIL = re.compile(r"[\s.!~ㅋㅎㅠㅜ^;]+$")


def is_question(text: str) -> bool:
    """묻는 말인가. 애매하면 질문으로 본다 (대답이 한 번 더 나올 뿐이다)."""
    t = nfkc(text).strip()
    if "?" in t:
        return True
    end = _TAIL.sub("", t)
    return bool(_ASK_WORD.search(t) or _ASK_END.search(end))
