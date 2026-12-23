"""방명록 답글을 보고 나면 대화방에서 그 이야기가 나온다."""

from datetime import datetime

from test_recall import content, enter, game, next_night, run  # noqa: F401

from app.game import guestbook
from app.game.homepage import read_page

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
