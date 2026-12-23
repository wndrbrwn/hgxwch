"""플레이어가 흘린 말을 회원들이 다음 밤에 먼저 꺼낸다 ("감기는 좀 어때용?").

- 말의 원문은 남기지 않는다. 무슨 얘기였는지(주제 이름)와 누가 들었는지만 둔다.
- 플레이어 자신의 지금 얘기로 분명할 때만 듣는다. 애매하면 흘려보낸다 (없는 말을 기억하는 쪽이 더 나쁘다).
- 무거운 얘기(부고, 병원, 죽고 싶다는 말)는 듣지 않는다. 잡담거리가 아니다.
- 입력 기록을 끈 판에서는 아무것도 듣지 않는다.
꺼내는 말은 content/chatter/b_recall.yaml, 내보내는 일은 chatter.py가 한다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from app.textnorm import is_question, nfkc

if TYPE_CHECKING:
    from app.content.schemas import ChatterThread
    from app.game.session import GameSession

MAX_LEN = 60  # 이보다 긴 말은 흘려듣는다

# 주제 → 플레이어 자신의 얘기로 보는 말 (공백을 뺀 글자에 맞춘다)
TOPICS: dict[str, str] = {
    "cold": r"감기(에|가|를)?(걸|기운|심|들|때문|몸살|안떨어|약먹|인듯|인거)|몸살(이|나|났|걸|기운)"
    r"|콧물|기침(이|나|을)|열(이)?(나요|나네|나서|난다|나는데|나$|펄펄)|목(이)?(부었|칼칼|따가)",
    "exam": r"(시험|모의고사|기말|퀴즈)(이에요|이야|임$|인데|있어|있는데|봐요|본다|봐야|보러|망)"
    r"|(내일|모레|오늘|다음주)(이|은)?(시험|모의고사|기말)",
    "ramen": r"라면(을|이나|이|도)?(또|하나|한개|두개)?(먹었|먹는|먹고|먹어|끓|드는|불었|물올)|컵라면|사발면",
    "fight": r"(엄마|어머니|아빠|아버지)(랑|하고|이랑|와|한테)"
    r"(또|방금|아까|오늘|좀|대판|크게)?(싸웠|싸워|다퉜|혼났|혼나)",
    "sleepless": r"(잠을|잠이|잠)?(한숨도|하나도|거의|통|잘)?못(잤|자겠|자고)|잠(이)?(안와|안온|안오)"
    r"|밤(을)?(새웠|샜|새서|새고)",
    "coldroom": r"보일러(가)?(고장|안돼|안되|안켜|안들|얼|꺼)|방(이)?(너무|진짜|완전|좀)?(추워|춥|냉골|얼음)"
    r"|손(이)?시려",
    "work": r"(알바|아르바이트)(를|가|하)?(갔다|끝나|끝내|하고왔|다녀|가야|가기|힘들|하느라|구했|시작)",
    "cat": r"(고양이|강아지|멍멍이|햄스터)(가|를|랑|한테)?"
    r"(키워|키우|길러|있어|있는데|울어|짖|밥|아파$|할퀴|무릎|옆에)",
    "broke": r"(돈(이|도)?(하나도|진짜|또)?(없어|없다|없네|없는데|떨어졌|다썼)|거지(야|됐|예요|임))",
}
# 남의 얘기, 지난 얘기, 옮기는 말, 아니라는 말
_NOT_MINE = re.compile(
    r"님|아저씨|시삽|0000|브릿팝|별사탕|새벽세시|은하수|하수|상우|물고기자리|쌤|친구|동생|누가|걔|그사람|그분"
    r"|(다고|다는|대요|댔|라던|라며)|(작년|옛날|예전|그때|그날|어릴)|안(걸렸|아파|싸웠|먹었)|(감기|시험|돈)조심|(적|일)(이)?없"
)
_HEAVY = re.compile(r"죽|병원|입원|수술|응급|돌아가|장례|때렸|맞았|이혼|자해")


@dataclass
class Told:
    """플레이어가 흘린 얘기 하나."""

    night: str
    room: set[str] = field(default_factory=set)  # 대화방에서 들은 NPC id
    whisper: set[str] = field(default_factory=set)  # 귓속말로 들은 NPC id


@dataclass
class Waited:
    """02:22의 아이디 앞에서 첫마디를 하기까지. 끝까지 말하지 않았으면 said가 False."""

    sec: int
    said: bool
    erased: bool = False  # 그동안 쳤다가 지웠다


@dataclass
class Awaited:
    """먼저 안부를 물은 사람이 대답을 기다린다. 무슨 대답에든 맞는 써 둔 말로 받는다."""

    npc: str
    line: str
    channel: str
    said_at: int  # 물은 직후의 대화 기록 길이


def topics_of(text: str) -> list[str]:
    t = re.sub(r"\s+", "", nfkc(text)).rstrip("~!.^ㅋㅎㅠㅜ")
    if len(t) > MAX_LEN or is_question(text) or _HEAVY.search(t) or _NOT_MINE.search(t):
        return []
    return [k for k, pat in TOPICS.items() if re.search(pat, t)]


def listen(s: GameSession, channel: str, heard: list[str], text: str) -> None:
    """이 말을 들은 회원들을 적어 둔다. 1~3막의 대화방과 귓속말만."""
    if not s.traces.enabled or s.act >= 4 or channel not in ("room", "whisper") or not heard:
        return
    for topic in topics_of(text):
        told = s.told.get(topic)
        if told is None:
            told = s.told[topic] = Told(s.night)
        elif told.night != s.night and topic not in s.recalled:
            told.night = s.night  # 아직 안 꺼낸 얘기를 또 했다. 새로 들은 셈 친다
        (told.whisper if channel == "whisper" else told.room).update(heard)


def ready(s: GameSession, t: ChatterThread) -> bool:
    """이 안부를 지금 꺼내도 되나. 전날까지 한 말만, 먼저 꺼내는 사람이 직접 들은 것만."""
    told = s.told.get(t.recalls or "")
    if told is None or told.night >= s.night:
        return False
    opener = t.lines[0].npc
    # 귓속말로만 들은 얘기를 대화방에서 꺼내지 않는다
    if opener not in (told.room | told.whisper if t.whisper else told.room):
        return False
    if t.again:
        return True
    return t.recalls not in s.recalled and s.night not in s.recalled.values()  # 하룻밤에 하나만


# ------------------------------------------------------------------ 02:22에 망설인 시간

FAST_SEC = 10  # 읽고 치는 시간까지 이 안이면 기다렸다는 듯 대답한 것이다
SLOW_SEC = 20
WON_PER_SEC = 45 / 180  # 시내 통화 3분에 45원


def entity_came(s: GameSession, now: float) -> None:
    s.live.entity_since, s.live.entity_erased = now, False


def first_word(s: GameSession, now: float, *, said: bool = True) -> None:
    """그 아이디가 있는 동안의 첫마디, 또는 말없이 나간 때. 한 밤에 한 번만 적는다."""
    since, s.live.entity_since = s.live.entity_since, None
    if since is not None and s.traces.enabled:
        s.waited[s.night] = Waited(round(now - since), said, s.live.entity_erased)


def erased_something(s: GameSession) -> None:
    if s.live.entity_since is not None:
        s.live.entity_erased = True


def last_wait(s: GameSession) -> Waited | None:
    """바로 전에 02:22를 겪은 밤의 기록."""
    return next((w for n, w in sorted(s.waited.items(), reverse=True) if n < s.night), None)


def wait_kind(s: GameSession) -> str | None:
    """fast | slow | erased | silent. 어중간하면 None (아무도 말하지 않는다)."""
    w = last_wait(s)
    if w is None:
        return None
    if not w.said:
        return "erased" if w.erased else "silent"
    return "fast" if w.sec <= FAST_SEC else "slow" if w.sec >= SLOW_SEC else None


def fill(s: GameSession, text: str) -> str:
    """대사의 자리표시자를 채운다."""
    text = text.replace("{handle}", (s.handle or "").replace("★", ""))
    w = last_wait(s)
    if w is not None:
        text = text.replace("{wait}", str(w.sec)).replace("{won}", str(max(1, round(w.sec * WON_PER_SEC))))
    return text
