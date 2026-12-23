"""이용 현황을 읽은 뒤 지운 말의 수를 묻고, 답한 숫자를 0000이 집계와 견준다."""

import pytest
from test_recall import answer, content, enter, game, run  # noqa: F401
from test_typo import say

from app.game import tally, usage
from app.game.persist import dumps, loads
from app.game.session import build_clock

POST = "bbs_a3_f_usage"


@pytest.mark.parametrize(
    ("text", "n"),
    [
        ("3줄이요", 3),
        ("저는 12줄 나왔어요", 12),
        ("두 줄ㅋㅋ", 2),
        ("전 다섯 개요", 5),
        ("하나도 없어요", 0),
        ("0", 0),
        ("안 지웠는데요", 0),
        ("02:22", None),
        ("지금 11시예요", None),
        ("그건 비밀이에요", None),
        ("3줄이나 4줄", None),
        ("몇 줄이면 많은 거예요?", None),
        ("한참 봤는데 까먹었어요", None),
        ("두고 봐요", None),
    ],
)
def test_only_a_clear_number_counts(text, n):
    assert tally.claim_of(text) == n


@pytest.fixture
def asked(content, game):  # noqa: F811
    """지운 말 5줄인 사람이 n4에 이용 현황을 읽고 대화방에 와서 질문을 받았다."""
    s, p, clock = game
    for i in range(5):
        s.traces.record("n1", 1, deleted_text=f"지운 문장 {i}번")
    while s.night != "n4":
        s.advance_night()
    enter(s, ["별사탕", "0000", "브릿팝"], "23:30")
    before = {e.chunk for e in run(p, s, clock, 5)}
    assert "공지 봤어용? 지운 말두 센대용ㅋㅋ" not in before
    s.read_posts.add(POST)
    usage.fill(s, content.bbs[POST].body)
    p._finish(s.chatter, clock.t)
    got = [e.chunk for e in run(p, s, clock, 60)]
    assert "철수님은 몇줄 나왔어용??" in got
    assert s.tally is not None
    return s, p, clock


def lines(p, s, clock):
    return [e.chunk for e in run(p, s, clock, 60)]


@pytest.mark.parametrize(
    ("said", "first"),
    [
        ("5줄이요", "집계와 일치함 ※"),
        ("한 줄도 없어요", "집계는 5줄임 ※"),
        ("2줄이요", "집계는 5줄임 ※"),
        ("30줄이요", "집계보다 많음. 5줄임 ※"),
    ],
)
def test_the_number_is_checked(content, asked, said, first):  # noqa: F811
    s, p, clock = asked
    say(content, s, said)
    assert lines(p, s, clock)[0] == first


def test_erasing_more_after_reading_is_not_a_lie(content, asked):  # noqa: F811
    s, p, clock = asked
    s.traces.record("n4", 3, deleted_text="사실은 세 줄이요")
    say(content, s, "5줄이요")
    assert lines(p, s, clock)[0] == "조회했을 때는 맞음. 지금은 6줄 ※"


def test_not_answering_is_left_alone(content, asked):  # noqa: F811
    s, p, clock = asked
    say(content, s, "그건 비밀이에요")
    got = lines(p, s, clock)
    assert not any("집계" in x for x in got)
    assert "철수님은 몇줄 나왔어용??" not in got


def test_nobody_asks_when_traces_are_off(content, game):  # noqa: F811
    s, p, clock = game
    s.traces.enabled = False
    while s.night != "n4":
        s.advance_night()
    enter(s, ["별사탕", "0000", "브릿팝"], "23:30")
    s.read_posts.add(POST)
    usage.fill(s, content.bbs[POST].body)
    assert "철수님은 몇줄 나왔어용??" not in lines(p, s, clock)


def test_the_one_who_asked_answers_and_it_survives_a_save(content, asked):  # noqa: F811
    s, _, _ = asked
    back = loads(dumps(s), lambda: build_clock(content))
    assert back.tally == s.tally
    assert answer(content, s, "room", None, "3줄이요") == ["앗 그렇구낭^^;;"]


def test_zero_and_really_zero(content, game):  # noqa: F811
    s, _, _ = game
    usage.fill(s, content.bbs[POST].body)
    tally.ask(s)
    say(content, s, "한 줄도 없어요")
    assert tally.kind(s) == "zero"
