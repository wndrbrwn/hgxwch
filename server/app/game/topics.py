"""플레이어 발화의 주제 분류 v1 (코드, 키워드). 단서·이벤트 조건(topic_asked, topic_said)에 쓰인다.

- 정밀도 우선: 엉뚱한 말에 단서가 풀리면 추리가 무너진다 (docs/eval.md). 분명한 표현만 잡는다.
- content 조건에서 실제로 쓰는 주제만 다룬다. 나머지 막 topics는 아직 조건에 쓰이지 않는다.
- LLM 분류기로 바꿀 때도 이 표가 정답 기준(골드)의 출발점이 된다.
- 고백(confession)은 세 갈래(대학생 거짓말, 오타 로그, 1998년 문 앞)를 따로 센다.
"""

from __future__ import annotations

import re

from app.content import ContentBundle
from app.game.session import GameSession
from app.textnorm import nfkc

# 주제 → 이 중 하나라도 맞으면 그 주제 (정규식, 공백 무시하고 비교)
_TOPICS: dict[str, tuple[str, ...]] = {
    "time_222": (r"(?<!\d)0?2[:시]22분?", r"두시이십이분"),  # '12시 22분', '222분'은 아니다
    "homepage": (r"홈페이지", r"홈피", r"~?galaxy"),
    "britpop_message": (r"(0000|운영자|시삽).*쪽지|쪽지.*(0000|운영자|시삽)",),
    "tell_perfect": (r"맞춤법.*완벽", r"틀린(데|게|글자).*없", r"띄어쓰기.*(정확|완벽)"),
    "tell_spelling": (r"아니였", r"맞춤법(?!.*일부러).*틀"),
    "tell_oldword": (r"필히",),
    "tell_precision": (r"분단위", r"몇분까지", r"\d{1,2}시\d{1,2}분.*(정확|딱)"),
    "tell_kome": (r"※", r"당구장표시", r"쌀미"),
}
_CONFESSION: dict[str, tuple[str, ...]] = {
    # '재수생 친구', '삼수생 많아요'는 고백이 아니다. 자기 얘기일 때만
    "student_lie": (
        r"대학생(이)?아니(?!죠|지(?!만)|냐)",
        r"대학(생|교?다니|교?다닌).{0,8}(거짓|뻥|구라)|대학생인척",
        r"(학번|학교|학과)(얘기|말)?.{0,8}(거짓|뻥|구라|지어낸|지어냈)",
        r"대학교?(에)?(붙었|합격).{0,6}(거짓|뻥|구라)",
        r"(저|나|전|난|제가|내가)(는|도)?(사실|실은|아직)?수험생(이에요|예요|이야|입니다|이거든)",
        r"수능.{0,8}(또|다시)(봐야|볼거|보려)",
        r"(저|나|전|난|제가|내가)(는|도)?수능(이번이)?(세|네|3|4)번째",
        r"(?<![가-힣])(저|나|난|전|제가|내가)(는|도)?(사실|실은|아직)?((삼수|재수)해|(학교|대학교?)(도|를|은)?안다(녀|니))",
        r"사실.*(삼수|재수)",
        r"(저|나|난|전|제가|내가).{0,4}(삼수|재수)생(?!친구|들|많|이랑|하고)",
        r"(삼수|재수)생(이에요|이야|입니다|이거든|이었|임)",
        r"(삼수|재수)(해요?$|하고있|했어|중이)",
        r"대학교?(을|에|은|도)?(안다니|안다녀|안갔|못갔|못가|못붙|떨어졌)",
        r"수능(을|만)?(또|다시|세번|네번|3번|4번).{0,3}(봐|봤|보고|볼|준비)",
    ),
    "typo_log": (
        r"오타.*(일부러|내가|저장|로그)",
        r"(일부러|내가).*오타",
        r"고쳐(준|주신).*(저장|모아|모았|다시읽|맨날|매일)",
        r"일부러.*(틀렸|틀리게|틀린)",
    ),
    "doorstep": (
        r"(98|1998)년?.*(문앞|현관|찾아)",
        r"문앞에.*(나|내가)",
        r"(모른다고|몰라요라?고?)(했|한거|한게|한건|말했|말한|대답)",
        r"문(을)?열어준.*(저|나|제|내)",
        r"(찾아왔을때|찾아온날|왔을때).*(저|나|제가|내가)",
        r"(문앞|현관).{0,12}(없다고|모른척|모르는척|모른다고)(했|한거|한게|말했)|그런사람없다고(했|한거|말했)",
        r"모른다고(해서|한거)(미안|죄송)",
        r"(저희|우리)집(에|으로)(오셨|왔었|왔잖|찾아)",
        r"편지.*(손에쥐|쥐고있)|편지.*(뜯어서|뜯고).*(척|숨|안|못|거짓)",
        r"(문연|문열었던|초인종|과외받던|과외하던).{0,10}(저|나)(예요|에요|야|였|맞|입니다)",
        r"(저|나|제가|내가)(는|가)?과외받던(걔|애|학생|사람)",
        r"봉투.{0,6}(뜯|쥐).{0,12}(척|못받|안받|모른)",
        r"(제가|내가|저가)그(네번째|4번째|4번)?집?(학생|애|사람|집)(이에요|예요|이야|야|입니다)",
        r"(네번째|4번째)집.{0,3}(저희|우리|제|저|나)",
        r"(그거|그사람|그애|그학생|4번|네번째)(이|은|는)?(저|나)(예요|에요|야|였|맞|입니다)",
    ),
}
# 남이 한 일을 옮기는 말('새벽세시님이 모른다고 했어요')은 고백이 아니다
_OTHERS_DID = re.compile(
    r"(님|아저씨|시삽|브릿팝|별사탕|0000|새벽세시|출근중|은하수|다들|전부|누가|일곱집|걔|쟤|동생|친구|사촌|선배|후배|엄마|아빠)"
    r"(이|가|은|는|도)"
)
_SELF = re.compile(
    r"(?<![가-힣])(저|나|난|전|제가|내가|저는|나는|저도|나도)(?![가-힣])|(저|나)(예요|에요|였|야|입니다)"
)
# '하수님이 고쳐주는 게 좋아서 일부러 틀렸어요'는 주어가 남이어도 자기 얘기다
_SELF_IMPLIED = re.compile(r"고쳐주.{0,8}(좋|기다|보고싶).{0,10}일부러")
CONFESSION_ALL = len(_CONFESSION)

# 대체 대사(fallback) 고르기 전용 느슨한 표. 게임 상태(단서·조건)에는 절대 쓰지 않는다.
# 틀려도 대사 한 줄이 덜 맞을 뿐이라 재현율을 우선한다. 주제 이름은 content/fallback 키와 같다.
_LOOSE: dict[str, tuple[str, ...]] = {
    "letter": (r"편지", r"쪽지"),
    "letter_v2": (r"편지", r"쪽지", r"번호"),
    "letter_v3": (r"편지", r"쪽지"),
    "letter_v4": (r"편지", r"쪽지"),
    "rules": (r"규칙",),
    "rule_7": (r"7번", r"칠번", r"인사"),
    "rule_10": (r"10번", r"십번"),
    "rule_12": (r"12번", r"십이번"),
    "london": (r"런던", r"영국"),
    "london_message": (r"런던", r"사서함", r"음성메시지", r"메시지"),
    "photo": (r"사진", r"스티커", r"부스", r"렌즈"),
    "hgxwch_count": (
        r"hgxwch",
        r"에이치지",
        r"(?<!\d)(7|49|343)명",
        r"일곱명",
        r"표(에|가|는)?.{0,4}(계산|숫자)",
    ),
    "hgxwch_name": (r"hgxwch",),
    "eunhasu_missing": (r"은하수", r"하수"),
    "eunhasu": (r"은하수", r"하수"),
    "meetup_place": (r"번개", r"장소", r"어디서(만나|모여|모이|모임|봐|봬|보나|보기|해요|하는)"),
    "meetup_1997": (r"정모", r"97년", r"1997"),
    "pisces": (r"물고기자리",),
    "y2k": (r"y2k", r"밀레니엄", r"2000년"),
    "birthday": (r"생일",),
    "work": (r"회사", r"알바", r"출근", r"무슨일(하|해)", r"하는일", r"직업", r"일(하세요|하시|하냐)"),
    "disk": (r"디스켓", r"플로피"),
    "cassette": (r"카세트", r"테이프"),
    "mod222": (r"222\.?mod", r"모드파일"),
    "notebook": (r"수첩",),
    "rule_gap": (r"빈번호", r"[89]번", r"번호.*(비어|없)"),
    "old_log": (r"로그(?!인|아웃)", r"97년", r"1997"),
    "logs_1997": (r"로그(?!인|아웃)", r"97년", r"1997"),
    "room_video": (r"동생방", r"영상", r"비디오", r"캠코더"),
    "star": (r"★", r"별표", r"별(은|을|이)?(왜|다들|붙|달았|단거)"),
    "chulgeun_missing": (r"출근중", r"아저씨"),
    "tutor": (r"과외", r"쌤"),
    "struck_13": (r"13번", r"십삼번", r"지워진규칙", r"줄그어"),
    "rule_authors": (r"누가(쓴|썼)", r"작성자", r"(쓴|썼던?)사람"),
    "girlfriend": (r"여친", r"여자친구", r"애인"),
    "pcbang_seen": (r"(pc방|피씨방|피시방|겜방|게임방).*(봤|본|뵀|뵌|계시|있던|있었)",),
    "log_habit": (r"로그.*모(으|아|은|았)", r"디스켓.*(몇장|모으|모아)"),
    "patrol": (r"순찰", r"경비.*(어때|힘들|무서|심심)"),
    "counting": (r"왜.*(세요|세는|세고|숫자)", r"숫자.*(왜|좋아)"),
    "family": (r"(딸|따님|아내|가족|와이프|사모님|부인)",),
    "album": (r"앨범",),
    "ghostwriting": (r"대필", r"연애편지"),
    # 플레이어가 PC방에 늦은 것 (안 온 사람 얘기는 빼고)
    "late": (
        r"^(?!.*(아저씨|출근|하수)).*(늦었|늦어서|늦어죄|지각|오래기다)",
        r"길(을|이)?(헤|못찾|잃)|차가?막",
    ),
    # 4막에서 마주 앉은 은하수 본인에게 (편지·규칙을 떠보는 말은 빼고)
    "really_you": (
        r"^(?!.*(편지|쪽지|규칙|보낸|보냈|썼|쓴)).*(진짜|정말|본인).{0,6}(은하수|하수|누나|언니)",
        r"^(?!.*(편지|쪽지|규칙|보낸|보냈|썼|쓴)).*(은하수|하수)(님|언니|누나)?(이|가)?(맞|이세요|이에요|이야\?|예요)",
    ),
    "where_been": (
        r"(그동안|여태|지금까지|며칠|몇일|왜|어디).{0,8}(어디|안(왔|들어|나타)|있었|계셨|갔었|가셨)",
    ),
    "seat_23": (r"23번", r"이십삼번", r"빈자리"),
}


def loose_topics(text: str) -> set[str]:
    """대체 대사용 주제 추정. classify의 결과(정밀)에 느슨한 키워드 결과를 더한다."""
    t = _squash(text).lower()
    found = classify(text)
    found |= {topic for topic, pats in _LOOSE.items() if any(re.search(p, t) for p in pats)}
    return found


MODERN = "modern"  # 잡담이 아니라 요즘 말을 들었을 때 (ai/written.py puzzled_line)
REAL_NAME = "real_name"  # 회원의 본명을 들었을 때 (ai/written.py real_name_line)
HOUR = "time_222"  # 02:22를 물었을 때 모른다고만 하는 말 (ai/written.py hour_line)
AUTHOR = "author"  # 규칙을 누가 썼냐고 물었을 때 (ai/written.py author_line)
# 잡담 주제 (content/smalltalk.yaml). 말 전체가 그 얘기일 때만 맞게 좁게 잡는다. 앞에 적힌 것이 먼저다
# 뜻이 뚜렷해서 막별 주제 대사(content/fallback)보다 먼저 보는 것.
# '편지 안 보내면 어떻게 돼요'에 편지 감상으로, '컴퓨터가 멈췄어요'에 타자 얘기로 답하지 않게
POINTED: dict[str, str] = {
    "letter_skip": r"^(?=.*(편지|7명|일곱명|쪽지))"
    r".*(안보내|보내야|보낼까|버렸|버려도|지웠|지워도|찢)",
    "phone_ask": r"(전화번호|연락처|삐삐번호|번호(알려|좀|가뭐))",
    "find_her": r"하수.*(찾아야|찾아봐|찾아보|찾으러|찾자|걱정|연락(해|안))",
    "about_her": r"하수(님|누나|언니)?(이|가|은|는)?(랑|이랑|하고)?"
    r".*(어떤사람|어떤분|어떤애|친했|친해|친한|친하)",
    "line_drop": r"(전화|접속|통신|회선|모뎀)(가|이|은)?(자꾸|계속|또)?끊(겨|기|어)|자꾸끊",
    "glitch": r"(화면|모니터)(이|가)?(이상|깨|꺼|안나|깜빡|멈)"
    r"|글자(가|들이)?(이상|깨|떴|나왔|떠)|이상한글(자|씨)"
    r"|컴퓨터(가|도)?(이상|멈|꺼|고장)|먹통",
    "stranger": r"^(?!.*(편지|규칙|사진|쪽지|hgxwch)).*(방금|아까|지금).*(누구|누가)",
    "awake": r"(왜|맨날|매일|항상).*(깨어|깨있|안자|안주무|밤새)",
    "newbie": r"^(?!.*(뭐하는|무슨|어떤)).*(처음인데|처음왔|처음이(에|라)|처음입|신입|잘부탁)",
    "headcount": r"^(?!.*(hgxwch|사진|표|계산|정모|한테|에게))"
    r".*몇명(이나|이)?(있|이에|이야|접속|이죠|이지|와)",
    "since": r"(언제가입|가입(한|하)(지|신지|셨)|여기오래|언제부터(하|있|여기))",
    "acquaint": r"(아는사이|만난적|만나본|만나봤|실제로(봤|본|만)|서로알)",
    "friend": r"(친구(해|하자|할래|하실|합시|돼|되)|친하게지)",
    "partner": r"^(?!.*(헤어|차였|싸웠)).*(남자친구|남친|사귀는(사람|분)|결혼(했|하셨)|솔로)",
    "looks": r"(어떻게생|잘생|이쁘|예쁘|예뻐|이뻐|키(가)?몇|키(가)?커)",
    "cute": r"(귀엽|귀여)",
    "police": r"(경찰|파출소|신고(해|하))",
    "prank": r"장난(치|이|하|아니|같)",
    "hiding": r"(숨기는|숨긴|숨기고|비밀(이)?있)",
    "disbelief": r"(안믿|못믿|미신|믿(어요|으세요|으셔)\?)",
    "typo": r"(맞춤법|오타|띄어쓰기).*(틀|났|나셨|이상|고치)",
    "worry": r"(고민(이|있|거)|걱정(이|돼|되)|힘든일)",
    "day": r"오늘(하루)?(은|도)?(어땠|어떠|어때|잘보내|뭐했)|잘지내|별일없",
    "student": r"^(?!.*(기말|시험|학점|거짓))(저|전|나|난)(는|도)?.*"
    r"(대학생|고등학생|재수생|수험생|고3|학생)(이|인|임|예)",
    "filler": r"^(네|넵|넹|응|아하|그렇구나|그렇군요|그래요|그래|아그래요|오|오오|헐|대박"
    r"|아네|그쵸|그렇죠)\??$",
}
SMALL_TALK: dict[str, str] = {
    **POINTED,
    "bye": r"(잘자|잘게요|^잘게$|굿나잇|굿나이트|수고하세|수고하십|"
    r"안녕히|이만가|먼저가|나갈게|나가볼|자러갈|내일봐|갈게요?$|들어가볼)",
    "greeting": r"^(여러분|다들|님들|모두|\S{1,6}(님|아저씨|오빠|언니|누나|형)?)?"
    r"(안녕|하이|방가|ㅎㅇ|헬로|반가|하이루|계세요|저왔)"
    r"|^(저|나)?(또|다시)?왔(다|어요?|습니다|당|음)$",
    "club": r"(뭐하는(동호회|곳|데|방|모임)|무슨(동호회|모임)|어떤(동호회|모임))",
    "alias": r"^(?!.*(hgxwch|은하수|물고기)).*(대화명|닉네임|닉넴).*(왜|뜻|이유|무슨|어떻게)"
    r"|^(?!.*(hgxwch|은하수|물고기)).*(왜|무슨|어떻게).*(대화명|닉네임|닉넴)",
    "sad": r"(헤어졌|헤어짐|차였|차임|우울|외로|외롭|속상|슬퍼|슬프|눈물|울었|울고싶|힘들다|^[ㅠㅜ]{2,}$)",
    "where": r"(어디(살|사세|사시|사는|사나|삼)|사는(데|곳)이?(어디|어딘))",
    "phonebill": r"(전화비|전화요금|통화료|고지서)",
    "movie": r"(영화|비디오(빌|가게|봤|보)|만화|드라마)",
    "computer": r"(컴퓨터|펜티엄|모뎀|타자(가|는|를|빠|느)|타수|독수리)",
    "love": r"(좋아해|좋아하는거같|사랑해|사귀자|사귈래|고백할)",
    "thanks": r"(고마워|고맙|감사해|감사합|땡큐)",
    "game": r"(오락실|오락(하|해|좋|잘)|(게임|겜)(하|해|할|좋|잘|뭐)|스타(하|할|한판))",
    "holiday": r"(새해|연말|크리스마스|성탄|밀레니엄때|떡국)",
    "doing": r"^(?!.*(내일|모레|주말|이따)).*(뭐해|뭐하(?!는(동호회|곳|데|방|모임|사람))|머해|모해|뭐하고)",
    "hungry": r"(배고프|배고파|배고픈|밥먹|저녁먹|저녁드|야식|출출|뭐먹)",
    "noise": r"(노크소리|발소리|이상한소리|무슨소리(가)?(났|나는|들)|문(을)?두드|밖에누가|누가밖에|창밖에)",
    "bedtime": r"(몇시에(자|주무|잠)|언제(자요|자냐|자나|주무)|몇시까지(있|안자|하))",
    "sleepy": r"(졸리|졸려|잠온|잠와|안자|안주무|피곤)",
    "bored": r"(심심|지루|할거없|할게없)",
    "weather": r"(추워|춥|눈와|눈온|눈오|날씨|비와|비온)",
    "age": r"(몇살|나이가|나이는|나이어떻)",
    "music": r"(노래|음악|테크노|가수|콘서트)",
    "scared": r"(무서|무섭|소름|겁나|오싹)",
    "school": r"(기말|중간고사|시험망|학점|수강|과제|방학)",
    "laugh": r"^[ㅋㅎ]{2,}$",
}


def small_talk(text: str) -> list[str]:
    """이 말이 건드리는 잡담 주제 (SMALL_TALK 순서)."""
    t = _squash(text).rstrip("~!.?^")
    return [topic for topic, pat in SMALL_TALK.items() if re.search(pat, t, re.IGNORECASE)]


def _squash(text: str) -> str:
    # 전각(０２：２２)도 같은 주제로 본다. 기호는 패턴에 쓰이므로(※, ★, :) 공백만 뺀다
    return re.sub(r"\s+", "", nfkc(text))


def classify(text: str) -> set[str]:
    t = _squash(text)
    found = {topic for topic, pats in _TOPICS.items() if any(re.search(p, t) for p in pats)}
    if confession_items(text):
        found.add("confession")
    return found


def confession_items(text: str) -> set[str]:
    """플레이어가 자기 얘기로 털어놓은 갈래. 남의 얘기와 되묻는 말은 세지 않는다."""
    t = _squash(text)
    mine = _SELF.search(nfkc(text)) or _SELF_IMPLIED.search(t)
    if not mine and (_OTHERS_DID.search(t) or t.endswith("?")):
        return set()
    # 고백 끝의 마침표·말줄임은 무시한다 ('삼수해요..')
    t = t.rstrip(".~!ㅠㅜ")
    return {k for k, pats in _CONFESSION.items() if any(re.search(p, t) for p in pats)}


class TopicTracker:
    """메시지 하나를 듣는 NPC들에게 주제를 기록한다. 고백 갈래가 다 모이면 confessed_all."""

    def __init__(self, content: ContentBundle) -> None:
        self._c = content
        self._by_handle = {c.handle: c.id for c in content.characters.values() if c.controlled_by is None}

    def listeners(self, s: GameSession, channel: str, to: str | None) -> list[str]:
        if to is not None:
            npc = self._by_handle.get(to) or (to if to in self._c.characters else None)
            return [npc] if npc else []
        if channel == "offline":
            act = self._c.acts.get(f"act{s.act}")
            cast = [k for k in (act.offline_cast if act else {}) if k in self._c.characters]
            # 은하수는 도착(ev_eunhasu) 뒤에야 같은 자리에 있다 (NpcDialogue._pcbang_cast와 같은 조건)
            return [k for k in cast if k != "eunhasu" or "ev_eunhasu" in s.events_done]
        return [self._by_handle[h] for h in sorted(s.live.room) if h in self._by_handle]

    def hear(self, s: GameSession, channel: str, to: str | None, text: str) -> set[str]:
        topics = classify(text)
        if channel != "offline":  # 고백은 마주 앉은 자리에서 한 것만 (02:22의 아이디에게 한 말은 세지 않는다)
            topics.discard("confession")
        if not topics:
            return topics
        who = self.listeners(s, channel, to)
        for npc in who:
            for topic in topics:
                s.topics_asked.add((npc, topic))
        if "confession" in topics and "eunhasu" in who:
            s.confession_items |= confession_items(text)
            if len(s.confession_items) >= CONFESSION_ALL:
                s.flags.add("confessed_all")
        return topics
