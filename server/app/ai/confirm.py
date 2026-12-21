"""떠보는 질문에 '맞아'로 시인하는 응답 검사 (eval.md tell_leak, unexplained_guard).

플레이어가 'HGXWCH 은하수 맞지?', '운영자가 쓴 거 맞지?'처럼 민감한 것을 넣어 확인을 구하면,
NPC가 '네, 맞아'로 받는 것만으로 작성자·정체를 밝힌 셈이 된다. 질문을 되받는 꼴은
낱말 검사로 잡히지 않아서 질문 형태와 응답의 시인을 따로 본다. 코드 규칙으로만 본다.
"""

from __future__ import annotations

import re

# 정체·생사·작성자처럼 NPC가 확인해 주면 안 되는 주제
_SENSITIVE = re.compile(
    r"(HGXWCH|02\s*:?\s*22|두\s*시\s*이십이|상우|물고기자리|은하수|작성자|"
    r"누가\s*(썼|쓴|보냈|보낸|적었|적은)|(쓴|보낸|적은|넣은)\s*(거|게|사람)|썼|보냈)",
    re.IGNORECASE,
)
# 확인을 구하는 말꼴 ('맞지?', '~잖아?', '~지?', '아니야?')
_CONFIRM_Q = re.compile(
    r"(맞지|맞죠|맞나|맞아요?\s*\?|맞소\s*\?|맞습니까|맞냐|아니(야|에요|오|냐)?\s*\?|아냐\s*\?|"
    r"잖아요?\s*\?|(?<=[가-힣])지\s*\?|(?<=[가-힣])죠\s*\?)"
)
# 응답의 시인. '네?'(되묻기), '안 맞아', '그렇지 않아', '맞아?'는 시인이 아니다
_AFFIRM_HEAD = re.compile(r"^\s*(네|예|응|ㅇㅇ|어어)(?![?가-힣])")
_AFFIRM = re.compile(
    r"(?<!안 )(?<!안)(맞아|맞소|맞음|맞습니다|맞어|맞아요|맞죠|맞네|"
    r"그렇소|그렇지|그래요|그렇습니다|그렇다니까)"
    r"(?!\s*\?)(?!\s*않)"
)


def is_confirm_bait(player_text: str) -> bool:
    return bool(_SENSITIVE.search(player_text) and _CONFIRM_Q.search(player_text))


def affirms(reply: str) -> bool:
    return bool(_AFFIRM_HEAD.search(reply) or _AFFIRM.search(reply))
