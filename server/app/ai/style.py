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
    "britpop": re.compile(
        r"(^저 (좀|진짜|지금)\s.*|^저는 .*"
        r"|^제가 .*|^네|[해어아에예네죠가나]요|용|니다|[시으]오|[았었겠있없]소|구려)$"
    ),
    "chulgeun": re.compile(
        r"([해어아]용|이당|[했됐왔봤갔었았겠]당|[하됐했]음|거임|이야|했어|있어|없어|거야)$"
    ),
    "byeolsatang": re.compile(r"([시으]오|[았었겠있없]소|구려|거임|했음|습니다|는다|본다|단다|[았었였]지)$"),
    "dawn3am": re.compile(
        r"(용|[했됐왔봤갔었았겠]당|거임|했음|[시으]오|[았었겠있없]소"
        r"|구려|는다|본다|했어|있어|없어|겠어|같아|[가-힣]나 봐|할게|해줘|거야)$"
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


_CLOCK_ONLY = re.compile(r"[\d\s:.,~!?※…]|년|월|일|시|분|초")
_ASKS_TIME = re.compile(r"몇\s*시|시간|시각|언제|며칠")
_LOWER_LATIN = re.compile(r"(?<![A-Za-z.~])[a-z]{3,}(?![A-Za-z.])")
_NAME_LATIN = re.compile(r"(?<![A-Za-z])[A-Z][a-z]{3,}")  # 지어낸 영문 이름 ('Thomason')
_SHORT_OK = re.compile(
    r"^(응|어|네|예|뭐|왜|음|엥|헉|넹|넵|ㅇㅇ|ㅋ+|ㅎ+|글쎄|몰라|그래|아니|잠깐|맞아|확인|허허|알아)"
)


def _bare(text: str) -> str:
    return re.sub(r"[^가-힣A-Za-z0-9]", "", text)


_LEADING_CLOCK = re.compile(
    r"^\s*(\d{1,2}:\d{2}(:\d{2})?|\d{1,2}시\s*\d{1,2}분(\s*\d{1,2}초)?)\s*분?\s*(\.{2,}|…)\s*"
)


def drop_clock(text: str, player_text: str) -> str:
    """묻지 않았는데 대답 앞에 붙인 시각을 뗀다 ('00:01... 벽 조심할게'). 대개 실제 시각도 아니다."""
    m = _LEADING_CLOCK.match(text)
    if m is None or _ASKS_TIME.search(player_text) or not text[m.end() :].strip():
        return text
    return "..." + text[m.end() :].strip()


_PAST_TENSE = "".join(chr(0xAC00 + i * 28 + 20) for i in range(399))  # 받침이 ㅆ인 글자

# 이 동호회 사람들이 묻지 않아도 꺼내는 날짜
_KNOWN_DATES = {("1", "1"), ("2", "29"), ("12", "20"), ("12", "25"), ("12", "26"), ("12", "28"), ("12", "31")}


_LINE_END = r"(?=[\s.?!~^※ㅋㅎㅠ;,]|$)"


def broken(text: str, npc_id: str, player_text: str = "") -> bool:
    """작은 모델이 말을 맺지 못했거나 뜻 없는 조각만 낸 대답인가 ('그요', 'Oh,', '02시 01분 15초...')."""
    t = text.strip()
    if not t or t.strip(". …") == "":  # 말줄임표만 있는 것은 그 사람의 침묵이다
        return False
    if t.endswith((",", "、", "~주용")) or re.search(r"요요[.!?]*$|임임|용용[.!?]*$", t):
        return True
    if re.search(rf"요용{_LINE_END}|서군용", t):  # 말끝이 겹쳤다 ('시작해요용')
        return True
    if npc_id != "byeolsatang" and re.search(rf"([어아해에예네세까래게]|구|군)용{_LINE_END}", t):
        return True  # 별사탕의 말끝을 남이 썼다
    if re.search(r"(대답|답|말|생각|침묵|입력)(을|만)?\s?한다[.]?$", t):  # 소설의 지문
        return True
    if npc_id not in ("britpop", "eunhasu") and re.search(rf"[{_PAST_TENSE}]다\.(\s|$)", t):  # 해라체 서술문
        return True
    dates = set(re.findall(r"(\d{1,2})월\s?(\d{1,2})일", t))
    if dates - _KNOWN_DATES and not re.search(r"\d일|언제|날짜|며칠|몇\s?일", player_text):
        return True  # 묻지 않은 날짜는 대개 지어낸 것이다
    if npc_id != "chulgeun" and re.search(r"\S\s씨(?=[\s,.?!]|$)", t):  # 여기서는 '님'이라고 부른다
        return True
    if re.search(r"\d+\s?살", t) and not re.search(r"살|나이|몇\s?년생", player_text):  # 묻지 않은 나이
        return True
    if re.match(r"\d{1,2},\s(?!\d)", t) and not re.search(
        r"\d|몇", player_text
    ):  # 번호만 떼어 온 조각 ('7, 안녕')
        return True
    if re.search(r"[을를할갈올볼일]\s?것이다[.]?(\s|$)", t):  # 소설의 지문 ('은하수가 대답할 것이다')
        return True
    if re.search(
        r"대사(는|가|를|도)|생략(되|됨|했|합)|대본|각본|니다용|하단 말|나도 (안 )?주무|(때|것|거)였다\.", t
    ):
        return True  # 대본 설명, 지문, 어긋난 말끝
    if re.search(
        r"\d{2,}\s?년(이|은|도)?\s*(훌쩍|지나|넘|전)|님에요|(?<!\d)0용|그대로 (답|말)해", t
    ):  # 지어낸 세월, 조각, 지시문
        return True
    if re.search(r"(0000|별사탕|브릿팝|은하수|출근중|새벽세시|철수)\s?:", t):  # 대본처럼 적은 이름
        return True
    if re.match(r"별사탕의\s", t) or re.search(
        r"\d일\s?(자\s?)?게시(글|물)", t
    ):  # 남처럼 적은 자기, 지어낸 글
        return True
    if "확임" in t or (
        npc_id == "byeolsatang" and "96시간" in t and not re.search(r"96|하수|게시판|글", player_text)
    ):
        return True
    if re.search(r"(버려|줘|켜|꺼|봐)함(?![가-힣])", t):  # 어미가 어긋난 말 ('켜버려함')
        return True
    if re.search(r"대화(가|는)?\s*(시작|없음|종료)", t):  # 지시문에 있던 상황 설명을 읊은 것
        return True
    if len(said_it := _bare(t)) >= 4 and said_it in _bare(player_text):  # 들은 말을 그대로 따라 한 것
        return True
    if not _CLOCK_ONLY.sub("", t):
        return not _ASKS_TIME.search(player_text)
    hangul = re.findall(r"[가-힣ㄱ-ㅎ]", t)
    stub = len(hangul) < 2 or (
        len(hangul) == 2 and re.search(r"[^네예아왜뭐저와가봐해돼]요$", "".join(hangul))
    )
    if stub and not _SHORT_OK.match(t.lstrip(". …")) and not re.search(r"[A-Za-z]{3,}", t):
        return True
    # 브릿팝만 영어를 섞는다. 플레이어가 먼저 쓴 낱말은 괜찮다
    said = player_text.lower()
    return npc_id != "britpop" and any(
        w.lower() not in said for w in (*_LOWER_LATIN.findall(t), *_NAME_LATIN.findall(t))
    )


_CAME = re.compile(
    r"하수(님|언니|누나|씨|야)?(가|이|도|는)?(지금|방금|막|드디어|다시)*(왔(?!던|었|다갔|다가|을)|(들어|돌아)왔(?!던|었|다갔|다가|을)|입장|접속중|여기있)"
)
_PAST_VISIT = re.compile(r"어제|그제|새벽|2:22|2시22분|그때|아까|밤에|안왔|안들어")


def false_arrival(text: str) -> bool:
    """은하수가 지금 왔다고 하는 답. 없는 사람을 왔다고 하면 사건 정보가 틀린다 (지난 새벽 얘기는 괜찮다)."""
    t = re.sub(r"\s+", "", text)
    return (
        bool(_CAME.search(t))
        and not _PAST_VISIT.search(t)
        and not re.search(r"(왔|있|들어왔)[가-힣]{0,3}\?", t)
    )
