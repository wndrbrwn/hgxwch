"""대화방에서 낸 오타를 회원들이 알아챈다."""

import pytest
from test_recall import content, enter, game, next_night, run  # noqa: F401

from app.game.persist import dumps, loads
from app.game.session import ChatLine, build_clock
from app.game.topics import TopicTracker
from app.game.typo import FIXES, find


@pytest.mark.parametrize(
    ("text", "fix"),
    [
        ("이러면 안되요?", ("안되요", "안 돼요")),
        ("그래도 되요", ("되요", "돼요")),
        ("금새 왔네요", ("금새", "금세")),
        ("저 먼저 갈께요", ("갈께", "갈게")),
        ("그래도 돼요", None),
        ("왠지 무서워요", None),
        ("안 되면 말고요", None),
        ("넹 알겠당ㅋㅋ", None),
        ("다시 들를께요", ("들를께", "들를게")),
        ("늦게 되서요", ("되서", "돼서")),
        ("어짜피 또 와요", ("어짜피", "어차피")),
        # 비슷하지만 맞는 말
        ("여러분들께 인사", None),
        ("선생님께 말했어요", None),
        ("구지가 외워야 돼요", None),
        ("그러다 살찌게요", None),
        ("그게 아니었어요", None),
    ],
)
def test_only_clear_mistakes_count(text, fix):
    assert find(text) == fix


def test_the_other_members_misspelling_is_left_alone():
    """'몇일'은 아무도 아는 체하지 않는다."""
    assert find("몇일 전부터 그랬어요") is None
    assert find("그게 아니였어요") is None  # 별사탕의 버릇
    assert find("건강하십시요") is None  # 규칙에 섞인 오타
    assert not any("몇일" in bad or "며칠" in good for bad, good in FIXES)


def say(content, s, text, channel="room", to=None):  # noqa: F811
    TopicTracker(content).hear(s, channel, to, text)
    s.chat_log.append(ChatLine(s.handle, text, channel, to))


def told(s, content):  # noqa: F811
    return {t.id for t in content.chatter if t.typo} & s.chatter.done


def test_someone_corrects_it_right_away_once_a_night(content, game):  # noqa: F811
    s, p, clock = game
    say(content, s, "그래도 되요")
    got = [e.chunk for e in run(p, s, clock, 30)]
    assert got[0] == "되요 아니구 돼요 맞죠용?"
    assert s.typo_nights == {"n1"}
    say(content, s, "금새 왔네요")
    run(p, s, clock, 60)
    assert told(s, content) == {"ch_typo_memorized"}


def test_the_next_night_someone_else_tries(content, game):  # noqa: F811
    s, p, clock = game
    next_night(s, ["출근중", "0000"], "23:40")
    say(content, s, "금새 왔네요")
    got = [e.chunk for e in run(p, s, clock, 40)]
    assert got[:2] == ["금세.", "그 아가씨가 하던 대로 해 봤소. 영 어색하구려."]


def test_nobody_brings_it_up_when_they_should_not(content, game):  # noqa: F811
    s, p, clock = game
    say(content, s, "그래도 되요", "whisper", "별사탕")  # 귓속말은 방에서 꺼내지 않는다
    assert s.typo is None
    say(content, s, "그래도 되요")
    s.chat_log += [ChatLine("별사탕", f"딴 얘기 {i}") for i in range(7)]  # 이미 지나간 말
    run(p, s, clock, 60)
    assert not told(s, content)


def test_it_is_forgotten_once_something_happens(content, game):  # noqa: F811
    """편지가 온 뒤에 한참 전 오타를 꺼내지 않는다."""
    s, p, clock = game
    say(content, s, "그래도 되요")
    s.events_done.add("ev_letter_v1")
    run(p, s, clock, 60)
    assert not told(s, content) and not s.typo_nights


def test_only_those_who_saw_it_speak(content, game):  # noqa: F811
    s, p, clock = game
    enter(s, ["브릿팝"], "23:40")
    say(content, s, "그래도 되요")
    enter(s, ["브릿팝", "별사탕", "0000"], "23:41")
    run(p, s, clock, 60)
    assert not told(s, content)


def test_nothing_is_noticed_when_the_record_is_off(content, game):  # noqa: F811
    s, _, _ = game
    s.traces.enabled = False
    say(content, s, "그래도 되요")
    assert s.typo is None


def test_the_sentence_is_not_stored_and_it_survives_a_restart(content, game):  # noqa: F811
    s, _, _ = game
    TopicTracker(content).hear(s, "room", None, "비밀인데 그래도 되요")
    again = loads(dumps(s), lambda: build_clock(content))
    assert again.typo == s.typo and "비밀" not in repr(s.typo)
