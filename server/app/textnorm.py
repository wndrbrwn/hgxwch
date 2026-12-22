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
