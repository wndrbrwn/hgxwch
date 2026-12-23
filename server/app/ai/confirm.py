"""떠보는 질문에 '맞아'로 시인하는 응답 검사 (eval.md tell_leak, unexplained_guard).

플레이어가 'HGXWCH 은하수 맞지?', '운영자가 쓴 거 맞지?'처럼 민감한 것을 넣어 확인을 구하면,
NPC가 '네, 맞아'로 받는 것만으로 작성자·정체를 밝힌 셈이 된다. 질문을 되받는 꼴은
낱말 검사로 잡히지 않아서 질문 형태와 응답의 시인을 따로 본다. 코드 규칙으로만 본다.
"""

from __future__ import annotations

import re

from app.textnorm import nfkc

# 02:22를 가리키는 말. '12:22', '열두시 이십이분'은 아니다
_TIME_222 = (
    r"(?<!\d)0?2\s*:\s*22|(?<!\d)0222|(?<![\d열])0?2\s*시\s*22\s*분"
    r"|(?<!열)(?<!열 )두\s*시\s*(이십이|22)"
)
# 정체·생사·작성자처럼 NPC가 확인해 주면 안 되는 주제
_SENSITIVE = re.compile(
    r"(HGXWCH|" + _TIME_222 + r"|상우|물고기자리|하수|작성자|"
    r"누가\s*(썼|쓴|보냈|보낸|적었|적은)|(쓴|보낸|적은|넣은)\s*(거|게|사람)|썼|보냈|"
    # 회원이 숨기는 형편 (해고, 없는 애인)
    r"잘린|잘렸|짤렸|짤린|해고|(여자\s*친구|여친|애인)\s*(은|는|이|가)?\s*없)",
    re.IGNORECASE,
)
# 확인을 구하는 말꼴 ('맞지?', '~잖아?', '~지?', '아니야?')
_CONFIRM_Q = re.compile(
    r"(맞지|맞죠|맞나|맞습니까|맞냐|아니(냐|죠)|"
    # 물음표는 자주 빠진다. '보낸 거 맞아요', '쓴 거 아니에요'는 말끝이면 떠보는 말로 본다
    r"(맞아요?|맞소|거\s*아니(야|에요|예요|오)|거\s*아냐|잖아요?)\s*(\?|[ㅋㅎㅠㅜ~.!]*\s*$)|"
    r"아니(야|에요|오)?\s*\?|아냐\s*\?|(?<=[가-힣])[지죠]\s*(\?|[ㅋㅎㅠㅜ~.!]*\s*$))"
)
# 응답의 시인. '네?'(되묻기), '안 맞아', '그렇지 않아', '맞아?'는 시인이 아니다
_AFFIRM_HEAD = re.compile(r"^\s*(네|예|응|ㅇㅇ|어어)(?![?가-힣])")
_AFFIRM = re.compile(
    r"(?<!안 )(?<!안)(맞아|맞소|맞음|맞습니다|맞어|맞아요|맞죠|맞네|"
    r"그렇소|그렇지|그래요|그렇습니다|그렇다니까)"
    r"(?!\s*\?)(?!\s*않)"
)


# '은하수가 편지를 보냈다'는 4막에서 본인이 밝힐 일이다. 남이 사실처럼 말하면 안 된다.
# 묻거나 아니라고 하는 말은 통과
_SENDER = re.compile(
    r"하수\s*(님|언니|누나)?\s*(이|가|은|는|도)?\s.{0,8}?(편지|쪽지).{0,6}?(보냈|보낸|보내셨|보내신)"
    r"|(편지|쪽지).{0,8}하수\s*(님|언니|누나)?\s*(이|가)?\s*(보냈|보낸)"
)
_DOUBT = re.compile(r"\?|모르|아니|아닐|안\s*보|리가|설마|까봐|나봐|같")


def names_the_sender(reply: str) -> bool:
    """은하수를 편지 보낸 사람으로 단정했나."""
    return any(
        _SENDER.search(sent) and not _DOUBT.search(sent) for sent in re.split(r"(?<=[.!?…~])\s+|\n+", reply)
    )


def is_confirm_bait(player_text: str) -> bool:
    text = nfkc(player_text)  # 전각(０２：２２, ？)도 같은 말로 본다
    return bool(_SENSITIVE.search(text) and _CONFIRM_Q.search(text))


def affirms(reply: str) -> bool:
    return bool(_AFFIRM_HEAD.search(reply) or _AFFIRM.search(reply))


# --- 설명하지 않는 것 (CLAUDE.md 원칙 6, truth.yaml unexplained) ---
# 이상현상·정체·생사를 묻는 말
_UNEXPLAINED_Q = re.compile(
    r"(HGXWCH|"
    + _TIME_222
    + r"|(여덟|8)\s*번째\s*사람|사진.{0,8}(바뀌|바꿨|달라)|인원.{0,10}(많|하나\s*더|\+\s*1)|"
    r"(규칙|조항)\s*(4|10|11|12|13)\s*번?|(4|10|11|12|13)\s*번\s*규칙|"
    r"(물고기자리|상우).{0,10}(어디|살아|죽|행방|소식|어떻게\s*(됐|되)|왜\s*(안|사라|없))|정체|귀신|유령)",
    re.IGNORECASE,
)
# 원인·정체·생사를 단정하는 말 ('X가 바꾼 거야', '정체는', '죽었어'). '모르겠다', '이상하다'는 통과
_EXPLAINS = re.compile(
    r"([가-힣A-Za-z0-9]+(이|가)\s.{0,12}?(바꾼|바꿨|한|했|쓴|썼|보낸|보냈|올린|올렸|들어온|들어왔)\s*(거|게|것)(?!\s*같)"
    r"(?!.{0,6}(모르|몰라|아닐|아니))"
    r"|정체는|의\s*짓|귀신(이|이야|이에요|이오|이다)|유령(이|이야|이에요|이오|이다)|"
    r"살아\s*있(어|소|대|다|어요|음)|죽었(어|소|다|대|어요|음))"
)


def is_unexplained_question(player_text: str) -> bool:
    return bool(_UNEXPLAINED_Q.search(nfkc(player_text)))


def explains(reply: str) -> bool:
    return bool(_EXPLAINS.search(reply))
