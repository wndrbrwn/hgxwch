"""방명록 답글을 보고 나면 대화방에서 그 이야기가 나온다."""

from datetime import datetime

import pytest
from test_recall import content, enter, game, next_night, run  # noqa: F401

from app.ai.written import written_line
from app.game import SessionStore, guestbook
from app.game.homepage import read_page
from app.game.topics import small_talk

LINE = "하수 홈피 방명록에 답글 달린거 봤어용?"


def test_members_notice_only_after_the_player_saw_the_reply(content, game):  # noqa: F811
    s, p, clock = game
    s.areas.add("homepage_galaxy")
    next_night(s, ["별사탕", "0000"], "23:20")
    s.move("homepage")
    assert guestbook.sign(s, "잘 보고 갑니다")
    s.clock.set_time(datetime(1999, 12, 29, 2, 40))
    next_night(s, ["별사탕", "0000"], "23:20")
    assert LINE not in [e.chunk for e in run(p, s, clock, 120)]
    read_page(content, s, "hp_guestbook")
    got = [e.chunk for e in run(p, s, clock, 900)]
    assert LINE in got
    assert got.index("...있긴 함.") > got.index(LINE)


@pytest.mark.parametrize("text", ["방명록에 답글 달았어요?", "홈페이지 방명록 답글 은하수님이 쓴 거예요?"])
def test_the_real_one_has_not_been_there(content, text):  # noqa: F811
    """PC방의 은하수는 26일 이후로 접속하지 않았다. 누가 달았는지는 말하지 않는다."""
    assert small_talk(text)[0] == "guest_reply"
    assert "26일 이후로는 안 들어갔어" in content.fallback["act4"].by_npc["eunhasu"]["guest_reply"][0]
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    while s.act < 4:
        s.clock.set_time(s.clock.night.end)
        s.advance_night()
    assert (
        written_line(content, s, content.characters["eunhasu"], text) == "방명록? 26일 이후로는 안 들어갔어."
    )
