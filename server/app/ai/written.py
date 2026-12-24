"""써 둔 대사 먼저. 플레이어의 말이 주제에 분명히 맞으면 모델을 부르지 않고 정해진 문장으로 답한다.

작은 모델보다 인물답고, 기다림도 없다. 한 문장은 한 판에 한 번만 쓰고, 떨어지면 모델이 이어받는다.
- 막별 주제 대사(content/fallback)를 먼저, 없으면 잡담(content/smalltalk.yaml, 1~3막)을 본다.
- 떠보기, 규칙 작성자, 설명하지 않는 것을 묻는 말에는 쓰지 않는다 (시인처럼 들릴 수 있다).
  규칙 작성자는 author_line, 나머지는 모델과 검증기 몫이다.
"""

from __future__ import annotations

import re
from collections.abc import Collection

from app.ai.attribution import asks_author
from app.ai.confirm import is_confirm_bait, is_unexplained_question
from app.ai.validator import given_name_hit, modern_word
from app.content import ContentBundle
from app.content.schemas import Character
from app.game.session import GameSession
from app.game.topics import (
    AUTHOR,
    BAIT,
    DODGE_ASK,
    DODGE_SAY,
    DODGE_SELF,
    EMERGENCY,
    HOUR,
    HURT,
    LISTEN,
    OWN_NAME,
    POINTED,
    REAL_NAME,
    SHRUG,
    TOLD,
    WHO,
    about_case,
    classify,
    idle_question,
    loose_topics,
    own_story,
    small_talk,
    took_too_much,
)
from app.textnorm import is_question, nfkc, squash

# 막이 바뀌어도 그대로인 얘기. 2~3막에서 그 막의 대사가 없으면 1막 것을 쓴다
_LASTING = (
    "work", "y2k", "birthday", "london", "meetup_1997", "pisces",
    "log_habit", "patrol", "counting", "family", "ghostwriting", "pcbang_seen",
    "trace", "reply_letter", "others_got", "seven_send", "letter_burn", "block", "everyday",
    "tell_kome", "tell_oldword", "tell_spelling", "tell_precision",
)  # fmt: skip
# 3막에 새로 쓴 대사가 없으면 2막 것을 이어 쓰는 주제
_STILL = ("homepage", "room_video", "elevator_5", "rule_gap")
# 플레이어가 1997년 일을 직접 본 뒤에는 모르는 척하는 대사로 넘기지 않는다
_PAST = {"meetup_1997", "pisces"}
_PAST_SEEN = {"c_old_log_1", "c_log_meetup_notice", "c_log_plea"}
# 그 일이 일어난 뒤에만 쓸 수 있는 대사 (막, 주제) → 그 일의 단서나 이벤트.
# 아직이면 다른 대사나 모델에게 넘긴다
_AFTER: dict[tuple[int, str], str] = {
    (1, "letter"): "c_letter_v1",
    (1, "rules"): "c_letter_v1",
    (1, "hgxwch_name"): "c_letter_v1",
    (2, "letter_v2"): "c_letter_v2",
    (2, "rule_gap"): "c_letter_v2",
    (2, "rule_7"): "c_letter_v2",
    (2, "photo"): "c_photo_plus1",
    (2, "london_message"): "c_london_wav",
    (2, "hgxwch_count"): "c_count_7",
    (2, "old_log"): "c_old_log_1",
    (3, "letter_v3"): "c_letter_v3",
    (3, "rule_10"): "c_letter_v3",
    (3, "photo"): "c_album_retro",
    (3, "hgxwch_count"): "c_count_table",
    (3, "that_night"): "c_log_plea",
    (3, "own_name"): "c_count_own_name",
    (3, "was_meetup"): "c_log_meetup_notice",
    (4, "was_meetup"): "ev_confront",
    (4, "why_silent"): "ev_confront_dawn",
    (4, "why_now"): "ev_confront",
    (4, "all_knew"): "ev_confront",
    (4, "fault"): "ev_confront",
    (4, "that_night"): "ev_confront",
    (4, "police"): "ev_confront",
    (4, "our_house"): "ev_confront_eunhasu",
    (4, "talk_him"): "ev_confront",
    (4, "old_log"): "ev_confront",  # 각자 털어놓는 장면 뒤에
    (4, "meetup_1997"): "ev_confront",
    (4, "disk"): "ev_confront_dawn",
    (4, "deleted_words"): "ev_confront_dawn",
    # 자주 나올 물음
    (1, "reply_letter"): "c_letter_v1",
    (1, "others_got"): "c_letter_v1",
    (1, "seven_send"): "c_letter_v1",
    (1, "deadline"): "c_letter_v1",
    (1, "letter_burn"): "c_letter_v1",
    (1, "letter_when"): "c_letter_v1",
    (1, "letter_says"): "c_letter_v1",
    (1, "block"): "c_letter_v1",
    (1, "trace"): "c_letter_v1",
    (2, "letter_changed"): "c_letter_v2",
    (2, "rules_clash"): "c_letter_v2",
    (3, "new_rule"): "c_letter_v3",
    (3, "star_what"): "c_letter_v3",
    (3, "table_mean"): "c_count_table",
    (3, "how_many_then"): "c_log_meetup_notice",
}
# 뜻이 뚜렷한 물음(POINTED) 가운데 그 일이 일어난 뒤에만 쓰는 것
_POINTED_AFTER = {
    "her_visit": "ev_222",
    "behind_who": "c_photo_plus1",
    "face_seen": "c_photo_plus1",
    "keeping": "c_letter_v1",
    "party_when": "ev_meetup_place",
    "where_sinchon": "ev_meetup_place",
    "tall_person": "c_photo_plus1",
    "album_him": "c_album_retro",
    "table_seen": "c_count_table",
}
# 정체를 묻는 말로 들려도 쓸 수 있는 것. 대사가 모른다고만 하고 아무것도 설명하지 않는다
_POINTED_ODD = {"how_read", "my_words"}
# 정체·원인을 물어도 쓸 수 있는 대사. 수를 세거나, 못 읽었다고만 한다
_NO_ANSWER = {"hgxwch_who", "hgxwch_count", "struck_13"}
# 그 일이 일어난 뒤에는 쓰지 않는 대사. 다 털어놓은 자리에서 '그 이름 어디서 봤어'라고 되묻지 않는다
_BEFORE: dict[tuple[int, str], str] = {(4, "sangwoo"): "ev_confront"}
MAX_HEARD = 32  # 긴 말은 주제 하나로 볼 수 없다


def puzzled_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """2000년 이후의 말을 들었을 때의 반응. 모델에게 맡기면 그 낱말을 아는 것처럼 따라 쓴다."""
    word = modern_word(text)
    lines = content.smalltalk.get(npc.id, {}).get("modern", [])
    if word is None or not lines:
        return None
    return _least_said(s, npc, [line.replace("{word}", word) for line in lines])


def _lines_for(
    content: ContentBundle, s: GameSession, npc: Character, topic: str, *, at_pcbang: str | None = None
) -> list[str]:
    """이 주제로 써 둔 대사. 4막에서 마주 앉아 하는 말은 content/fallback/act4.yaml에 따로 있다."""
    if s.act < 4:
        return content.smalltalk.get(npc.id, {}).get(topic, [])
    act4 = content.fallback.get("act4")
    return act4.by_npc.get(npc.id, {}).get(at_pcbang or topic, []) if act4 is not None else []


def _least_said(s: GameSession, npc: Character, lines: list[str]) -> str:
    said = [c.text for c in s.chat_log if c.speaker == npc.handle]
    return min(lines, key=said.count)  # 덜 쓴 것부터


# 게임 밖 안내. 인물의 말이 아니라 실제 사람에게 하는 말이라, 1999년 말투와 용어 규칙을 따르지 않는다
OUTSIDE = "[게임 밖 안내]"
HELP_HURT = (
    f"{OUTSIDE} 혹시 지금 정말 힘드시다면 혼자 견디지 마세요. "
    "자살예방상담전화 109, 청소년상담전화 1388(휴대전화는 지역번호+1388)에서 24시간 이야기를 "
    "들어 줍니다. 급하면 119로 전화하세요."
)
HELP_OVERDOSE = (
    f"{OUTSIDE} 실제로 약을 많이 먹었다면 지금 괜찮은 것 같아도 바로 119로 전화하세요. "
    "먹은 약의 이름과 양을 알려 주면 됩니다. 마음이 힘들 때는 자살예방상담전화 109에서 "
    "24시간 이야기를 들어 줍니다."
)
HELP_EMERGENCY = f"{OUTSIDE} 실제로 일어난 일이라면 게임을 멈추고 지금 119로 전화하세요."

HELP_ABUSE = (
    f"{OUTSIDE} 실제로 맞고 있다면 혼자 참지 마세요. 위험하면 112로, "
    "이야기할 곳이 필요하면 청소년상담전화 1388(휴대전화는 지역번호+1388)로 전화하세요. 24시간 받습니다."
)
_BEATEN = re.compile(r"(엄마|아빠|부모님|아버지|어머니|새아빠|새엄마|삼촌).{0,8}(때려|때렸|때리|한테맞)")


def outside_help(text: str) -> str | None:
    """정말로 한 말일 수 있을 때 화면에 함께 띄우는 실제 상담 안내."""
    topics = small_talk(text)
    if HURT in topics:
        return HELP_OVERDOSE if took_too_much(text) else HELP_HURT
    if _BEATEN.search(squash(text)):
        return HELP_ABUSE
    return HELP_EMERGENCY if EMERGENCY in topics else None


def hurt_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """죽고 싶다는 말이나 사람이 쓰러졌다는 말. 정말로 한 말일 수 있다.

    몇 막이든 무시하거나 농담하거나 모델에게 맡기지 않는다.
    """
    topics = small_talk(text)
    if HURT in topics:
        lines = content.smalltalk.get(npc.id, {}).get(HURT, [])
    elif EMERGENCY in topics:
        lines = _lines_for(content, s, npc, EMERGENCY)
    else:
        return None
    return _least_said(s, npc, lines) if lines else None


def real_name_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """플레이어가 회원의 본명을 꺼냈을 때 (1~3막). 아는지 모르는지 드러내지 않고, 본명은 안 부른다고만 한다.

    모델에게 맡기면 그 이름을 되뇌거나 누구인지 짚는다. 플레이어와 이름이 같으면 자기 얘기로 본다.
    """
    lines = content.smalltalk.get(npc.id, {}).get(REAL_NAME, [])
    if s.act >= 4 or not lines:
        return None
    own = s.real_name or ""
    names = [n for k, n in content.truth.real_names.items() if k != "player" and not n.startswith("{")]
    others = [n for n in names if n[1:] != own[1:]]
    full = any(n in squash(text) for n in others)
    if not full and given_name_hit(text, tuple(n[1:] for n in others if len(n) == 3)) is None:
        return None
    return _least_said(s, npc, lines)


def own_name_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """플레이어가 자기 본명을 방에 쳤을 때 (1~3막). 이름은 되뇌지 않고, 여기서는 대화명만 쓴다고만 한다."""
    lines = content.smalltalk.get(npc.id, {}).get(OWN_NAME, [])
    own = squash(s.real_name or "")
    if s.act >= 4 or not lines or len(own) < 3 or own in squash(s.handle or "") or is_question(text):
        return None
    return _least_said(s, npc, lines) if own in squash(text) else None


# 물음표가 없어도 대답을 바라는 말
_TELL_ME = re.compile(r"(말|얘기|이야기|설명|대답)?(을|좀)?(해|알려|가르쳐|들려)(줘|주세|주라|봐)")
# 상대 본인의 일을 묻거나 상대의 것을 보여 달라는 말
_TO_YOU = re.compile(r"(^|\s)(너|넌|네가|니가|너는|너도|님은|님이|님도|당신)(\s|$)|(좀|한번)\s*(봐도|보여)")


def _too_early(content: ContentBundle, s: GameSession, npc: Character, text: str) -> bool:
    """마지막 밤에, 할 말은 있지만 아직 꺼낼 때가 아닌 주제인가. 모른다고 해 놓고 곧 털어놓지 않게 한다."""
    acts = content.fallback.get(f"act{s.act}")
    if s.act < 4 or acts is None:
        return False
    lines = acts.by_npc.get(npc.id, {})
    return any(t in lines and not topic_ready(s, t) for t in loose_topics(text))


def last_resort(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """어느 주제에도 안 걸린 말. 묻는 말이면 모른다고, 본인 일이면 나중에, 아니면 들었다고 한다."""
    if not squash(text):
        return None
    topic = DODGE_SAY
    if is_question(text) or _TELL_ME.search(squash(text)):
        own = npc.called_in(text) or _TO_YOU.search(nfkc(text)) or _too_early(content, s, npc, text)
        topic = DODGE_SELF if own else DODGE_ASK
    lines = _lines_for(content, s, npc, topic)
    return _least_said(s, npc, lines) if lines else None


def author_line(
    content: ContentBundle, s: GameSession, npc: Character, text: str, opened: Collection[str]
) -> str | None:
    """규칙을 누가 썼는지 물었을 때. 이름이 안 적혀 있다는 것만 말하고, 자기가 썼는지도 말하지 않는다.

    자기가 쓴 규칙을 말해도 되는 때(opened에 그 비밀이 있다)와 편지가 오기 전에는 쓰지 않는다.
    """
    lines = _lines_for(content, s, npc, AUTHOR, at_pcbang="rule_authors")
    if not lines or "c_letter_v1" not in s.clues or not asks_author(text):
        return None
    if any(sec.rule_author and sec.id in opened for sec in npc.secrets):
        return None
    return _least_said(s, npc, lines)


def how_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """쓴 사람을 어떻게 알아내냐는 말 (1~3막). 견줘 보라고만 하고 누구 버릇인지는 안 말한다."""
    lines = content.smalltalk.get(npc.id, {}).get("how_find", [])
    if s.act >= 4 or not lines or "c_letter_v1" not in s.clues or len(text) > MAX_HEARD:
        return None
    return _least_said(s, npc, lines) if "how_find" in small_talk(text) else None


def hour_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """02:22를 물었을 때. 못 봤거나 모른다고만 한다. 새벽세시는 자기 대사가 따로 있다."""
    lines = _lines_for(content, s, npc, HOUR)
    if not lines or len(text) > MAX_HEARD or HOUR not in classify(text):
        return None
    return _least_said(s, npc, lines)


_WHO_IS = re.compile(r"hgxwch.*(누구|뭐|무슨|정체|사람|뜻)|(누구|정체).*hgxwch", re.IGNORECASE)


def who_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """HGXWCH가 누구인지 물었을 때 (1~3막). 아무도 모른다. 짐작도 하지 않는다."""
    lines = content.smalltalk.get(npc.id, {}).get(WHO, [])
    if s.act >= 4 or not lines or len(text) > MAX_HEARD or not _WHO_IS.search(squash(text)):
        return None
    return _least_said(s, npc, lines)


def dodge_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """물고기자리의 행방과 규칙의 뜻을 물었을 때. 모두 모른다고만 한다."""
    if len(text) > MAX_HEARD:
        return None
    heard = small_talk(text)
    topic = (
        "fate" if "fate" in heard else "rule_any" if "rule_any" in heard and "my_words" not in heard else None
    )
    if topic is None or (topic == "rule_any" and "c_letter_v1" not in s.clues):
        return None
    lines = _lines_for(content, s, npc, topic)
    return _least_said(s, npc, lines) if lines else None


def one_more_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """인원이 한 명 많다는 말 . 봤다고도 하고 못 본 척도 하지만 누구인지는 말하지 않는다."""
    lines = _lines_for(content, s, npc, "one_more")
    if not lines or len(text) > MAX_HEARD or "one_more" not in small_talk(text):
        return None
    return _least_said(s, npc, lines)


def unknown_line(
    content: ContentBundle, s: GameSession, npc: Character, text: str, opened: Collection[str] = ()
) -> str | None:
    """설명하지 않는 것을 물었을 때의 대사: 규칙 작성자, 02:22, HGXWCH, 한 명 많은 인원."""
    return (
        how_line(content, s, npc, text)
        or author_line(content, s, npc, text, opened)
        or hour_line(content, s, npc, text)
        or who_line(content, s, npc, text)
        or one_more_line(content, s, npc, text)
        or dodge_line(content, s, npc, text)
    )


def topic_ready(s: GameSession, topic: str) -> bool:
    """이 막에서 이 주제의 대사를 써도 되나 (그 일이 이미 일어났나)."""
    if _BEFORE.get((s.act, topic)) in s.events_done:
        return False
    due = _AFTER.get((s.act, topic))
    return due is None or due in s.clues or due in s.events_done


def _harmless(text: str) -> bool:
    """이상현상 낱말이 들어 있어도 써 둔 대사로 답해도 되나 ('귀신 믿어요?' 같은 그냥 잡담).

    이 방에 온 것이 귀신이냐고 묻는 말은 아니다.
    """
    if "pager_code" in small_talk(text):  # 삐삐에 0222가 찍혔다는 말. 적어 두라고만 한다
        return True
    rest = re.sub("귀신|유령", "", text)
    return bool({"ghost", "scary_story"} & set(small_talk(text))) and not (
        is_unexplained_question(rest) or about_case(text)
    )


def written_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    # '10번 이거 내가 쓴 말인데'는 누가 썼는지 묻는 말이 아니다
    if len(text) > MAX_HEARD or (asks_author(text) and "my_words" not in small_talk(text)):
        return None
    # 마주 앉은 은하수에게 '진짜 은하수님 맞아요?'는 떠보기가 아니라 본인 확인이다
    herself = npc.id == "eunhasu" and s.act >= 4 and "really_you" in loose_topics(text)
    if is_confirm_bait(text) and not herself:
        return None
    # 정체·원인을 묻는 말. 설명이 아닌 대사만 쓴다
    odd = is_unexplained_question(text) and not _harmless(text)
    pools: list[list[str]] = []
    act = content.fallback.get(f"act{s.act}")
    by_topic = act.by_npc.get(npc.id, {}) if act is not None else {}
    asked = loose_topics(text)
    if s.act >= 4:  # 마주 앉은 자리의 잡담은 content/fallback/act4.yaml에 같은 주제 이름으로 따로 있다
        chat = set(small_talk(text)) - asked
    pointed = [t for t in small_talk(text) if t in POINTED and (not odd or t in _POINTED_ODD)]
    pointed = pointed if s.act < 4 else []
    seen = s.clues | s.events_done
    pointed = [t for t in pointed if _POINTED_AFTER.get(t, "") in seen or t not in _POINTED_AFTER]
    if pointed:  # 무엇을 묻는지 뚜렷하다. 낱말만 겹치는 막별 대사는 보지 않는다
        mine = content.smalltalk.get(npc.id, {})
        by_topic, asked = {}, set()
        pools += [mine[t] for t in pointed if t in mine]
    for topic, lines in by_topic.items():
        if odd and topic not in _NO_ANSWER:
            continue
        if topic in asked and topic_ready(s, topic):
            pools.append(lines)
    if s.act >= 4 and not odd:  # 사건 얘기가 먼저다
        pools += [lines for topic, lines in by_topic.items() if topic in chat and topic_ready(s, topic)]
    if (
        not odd
        and s.act == 3
        and "photo" in asked
        and "c_photo_plus1" in s.clues
        and "act2" in content.fallback
    ):
        if not topic_ready(s, "photo"):  # 앨범 사진이 나오기 전에 사진을 물으면 아직 2막의 부스 사진 얘기다
            pools.append(content.fallback["act2"].by_npc.get(npc.id, {}).get("photo", []))
    if not odd and s.act == 3 and "act2" in content.fallback:
        second = content.fallback["act2"].by_npc.get(npc.id, {})
        pools += [second[t] for t in _STILL if t in second and t in asked and t not in by_topic]
    if not odd and s.act in (2, 3) and "act1" in content.fallback:
        first = content.fallback["act1"].by_npc.get(npc.id, {})
        skip = _PAST if s.clues & _PAST_SEEN else set()
        pools += [first[t] for t in _LASTING if t in first and t in asked and t not in skip]
    if not odd and s.act < 4:
        mine = content.smalltalk.get(npc.id, {})
        pools += [mine[t] for t in small_talk(text) if t in mine]
    said = [c.text for c in s.chat_log if c.speaker == npc.handle and len(c.text) > 3]
    for lines in pools:
        for line in lines:
            line = line.replace("{handle}", (s.handle or "").replace("★", ""))
            if not any(t in line for t in said):
                return line
    return None


_NOT_TOLD = {"late", "going", "really_you", "where_home"}  # 다시 물어도 '그게 다'라고 할 말이 아닌 주제


def _told_all(content: ContentBundle, s: GameSession, npc: Character, text: str) -> bool:
    """이 막의 사건 주제를 물었고 써 둔 대사가 있는데 이미 다 말했나 (written_line이 비었을 때만 부른다)."""
    act = content.fallback.get(f"act{s.act}")
    if act is None or len(text) > MAX_HEARD or not is_question(text):
        return False
    mine = act.by_npc.get(npc.id, {})
    asked = loose_topics(text) - _NOT_TOLD
    said = {c.text for c in s.chat_log if c.speaker == npc.handle}
    return any(t in mine and topic_ready(s, t) and said & set(mine[t]) for t in asked)


_NOTHING_SAID = {"huh", "digits"}  # 뜻이 없는 입력. 되풀이하면 대답도 되풀이한다
REUSE_AFTER = 6  # 그 사이 다른 말을 이만큼 했으면 같은 대답을 또 해도 사람답다


def _said_long_ago(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """써 둔 잡담을 다 쓴 주제를 또 물었을 때. 한참 전에 한 대답을 다시 한다 (나이를 물으면 같은 나이로)."""
    if len(text) > MAX_HEARD:
        return None
    said = [c.text for c in s.chat_log if c.speaker == npc.handle and len(c.text) > 3]
    before, recent = said[:-REUSE_AFTER], said[-REUSE_AFTER:]
    for topic in small_talk(text):
        for line in _lines_for(content, s, npc, topic):
            if topic in _NOTHING_SAID or (
                any(t in line for t in before) and not any(t in line for t in recent)
            ):
                return line
    return None


def chat_line(content: ContentBundle, s: GameSession, npc: Character, text: str) -> str | None:
    """맞는 주제가 없는 잡담에 쓰는 맞장구·얼버무림. 어디에나 붙는 말이라 줄마다 한 번만 쓴다.

    작은 모델은 이런 말에 엉뚱한 대답을 한다. 모델이 좋으면 모델에게 맡기고, 답이 버려졌을 때만 쓴다.
    """
    if modern_word(text) or is_unexplained_question(text) or asks_author(text):
        return None
    if is_confirm_bait(text):
        topic = BAIT
    elif _told_all(content, s, npc, text):
        topic = TOLD
    else:
        topic = LISTEN if own_story(text) else SHRUG if idle_question(text) else None
    if topic is None:
        return _said_long_ago(content, s, npc, text)
    said = [c.text for c in s.chat_log if c.speaker == npc.handle]
    lines = _lines_for(content, s, npc, topic)
    return next((line for line in lines if not any(t in line for t in said if len(t) > 3)), None)
