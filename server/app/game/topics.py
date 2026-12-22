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
    "tell_spelling": (r"아니였", r"맞춤법.*틀"),
    "tell_oldword": (r"필히",),
    "tell_precision": (r"분단위", r"몇분까지", r"\d{1,2}시\d{1,2}분.*(정확|딱)"),
    "tell_kome": (r"※", r"당구장표시", r"쌀미"),
}
_CONFESSION: dict[str, tuple[str, ...]] = {
    # '재수생 친구', '삼수생 많아요'는 고백이 아니다. 자기 얘기일 때만
    "student_lie": (
        r"대학생아니",
        r"대학생이라고.*거짓",
        r"사실.*(삼수|재수)",
        r"(저|나|난|전|제가|내가).{0,4}(삼수|재수)생(?!친구|들|많|이랑|하고)",
        r"(삼수|재수)생(이에요|이야|입니다|이거든|이었|임)",
    ),
    "typo_log": (r"오타.*(일부러|내가|저장|로그)", r"(일부러|내가).*오타"),
    "doorstep": (r"(98|1998)년?.*(문앞|현관|찾아)", r"문앞에.*(나|내가)"),
}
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
    "hgxwch_count": (r"hgxwch", r"에이치지"),
    "hgxwch_name": (r"hgxwch",),
    "eunhasu_missing": (r"은하수", r"하수"),
    "eunhasu": (r"은하수", r"하수"),
    "meetup_place": (r"번개", r"장소", r"어디서"),
    "meetup_1997": (r"정모", r"97년", r"1997"),
    "y2k": (r"y2k", r"밀레니엄", r"2000년"),
    "birthday": (r"생일",),
    "work": (r"회사", r"알바", r"출근"),
    "disk": (r"디스켓", r"플로피"),
    "cassette": (r"카세트", r"테이프"),
    "mod222": (r"222\.?mod", r"모드파일"),
    "notebook": (r"수첩",),
    "rule_gap": (r"빈번호", r"[89]번", r"번호.*(비어|없)"),
    "old_log": (r"로그", r"97년", r"1997"),
    "logs_1997": (r"로그", r"97년", r"1997"),
    "room_video": (r"동생방", r"영상", r"비디오", r"캠코더"),
    "star": (r"★", r"별표"),
    "chulgeun_missing": (r"출근중", r"아저씨"),
    "tutor": (r"과외", r"쌤"),
    "struck_13": (r"13번", r"십삼번", r"지워진규칙", r"줄그어"),
    "rule_authors": (r"누가(쓴|썼)", r"작성자", r"(쓴|썼던?)사람"),
    "seat_23": (r"23번", r"이십삼번", r"빈자리"),
}


def loose_topics(text: str) -> set[str]:
    """대체 대사용 주제 추정. classify의 결과(정밀)에 느슨한 키워드 결과를 더한다."""
    t = _squash(text).lower()
    found = classify(text)
    found |= {topic for topic, pats in _LOOSE.items() if any(re.search(p, t) for p in pats)}
    return found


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
    t = _squash(text)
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
