"""인물의 말끝 검사. 뜻은 맞는데 다른 사람처럼 말한 답을 골라낸다 (0000이 '맞아요'라고 하는 것).

누설 검사와 달리 약한 검사다. 걸리면 한 번 다시 만들고, 그래도 안 되면 처음 답을 쓴다.
기준은 써 둔 대사 전체가 통과하는지로 맞춘다 (tests/test_style.py).
"""

from __future__ import annotations

import re

_SENT = re.compile(r"(?<=[.!?…~])\s+|\n+")
_TAIL = re.compile(r"[\s.!?…~※^;ㅋㅎㅠㅜ]+$")

# 그 사람이 쓰지 않는 말끝 (문장 끝 기호를 뗀 뒤)
_WRONG: dict[str, re.Pattern[str]] = {
    "sysop": re.compile(
        r"([가-힣]요|용|니다|[시으]오|[았었겠있없]소|구려|는다|본다|이야|거야|했어|있어|없어)$"
    ),
    "britpop": re.compile(r"([해어아에예네죠]요|용|니다|[시으]오|[았었겠있없]소|구려)$"),
    "chulgeun": re.compile(
        r"([해어아]용|이당|[했됐왔봤갔었았겠]당|[하됐했]음|거임|이야|했어|있어|없어|거야)$"
    ),
    "byeolsatang": re.compile(r"([시으]오|[았었겠있없]소|구려|거임|했음|습니다|는다|본다)$"),
    "dawn3am": re.compile(
        r"(용|[했됐왔봤갔었았겠]당|거임|했음|[시으]오|[았었겠있없]소|구려|는다|본다|했어|있어|없어)$"
    ),
    "eunhasu": re.compile(r"([해어아에예네죠]요|용|니다|거임|했음|[시으]오|구려)$"),
}
NUDGES: dict[str, str] = {
    "sysop": "말끝을 '~임', '~함', '~음'으로 끊는다. '요'나 '다'로 끝내지 않는다.",
    "britpop": "반말로 쓴다. '요'로 끝내지 않는다.",
    "chulgeun": "말끝을 '~하오', '~구려', '~시오'로 한다.",
    "byeolsatang": "말끝을 '~용', '~당'으로 밝게 한다.",
    "dawn3am": "'...'로 시작해 '~요'로 짧게 끝낸다.",
    "eunhasu": "반말로 짧고 바르게 쓴다. '요'로 끝내지 않는다.",
}


def off_style(text: str, npc_id: str) -> bool:
    """한 문장이라도 그 사람이 쓰지 않는 말끝이면 True."""
    wrong = _WRONG.get(npc_id)
    if wrong is None:
        return False
    return any(wrong.search(_TAIL.sub("", s)) for s in _SENT.split(text.strip()) if s.strip())
