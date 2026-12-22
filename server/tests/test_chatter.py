"""대화방 수다: 순서, 플레이어 우선, 연출 중 침묵, 중단."""

import dataclasses

import pytest

from app.api.models import NpcMessageEvent, NpcTypingEvent
from app.content import load_content
from app.content.loader import default_content_dir, validate_content
from app.content.schemas import ChatterThread
from app.game import EventRunner, SessionStore
from app.game.chatter import PLAYER_HOLD_SEC, RESUME_GAP_SEC, STALE_SEC, ChatterPlayer
from app.game.session import SentMessage


def thread(id, lines, **kw):
    cast = kw.pop("cast", sorted({n for n, _ in lines}))
    return ChatterThread(
        id=id,
        night=kw.pop("night", "n1"),
        cast=cast,
        lines=[{"npc": n, "text": t, "gap": 2} for n, t in lines],
        **kw,
    )


BOOTH = thread("ch_booth", [("byeolsatang", "부스 추웠당"), ("sysop", "난로 있음"), ("byeolsatang", "고장")])
Y2K = thread("ch_y2k", [("sysop", "4일 남음")])


class Clock:
    t = 100.0

    def __call__(self):
        return self.t


@pytest.fixture
def play():
    def make(*threads):
        content = dataclasses.replace(load_content(default_content_dir()), chatter=list(threads))
        s = SessionStore(content).create()
        s.signup("김철수", "철수")
        s.connect()
        s.move("club")
        s.move("chat_room")
        s.live.room = {"별사탕", "0000"}
        clock = Clock()
        return s, ChatterPlayer(content, EventRunner(content), lambda n, t: 1.0, now=clock), clock

    return make


def run(p, s, clock, sec):
    out = []
    for _ in range(int(sec)):
        clock.t += 1
        out += p.tick(s)
    return out


def said(ev):
    return [(e.handle, e.chunk) for e in ev if isinstance(e, NpcMessageEvent)]


def test_plays_threads_in_order_with_typing_first(play):
    s, p, clock = play(BOOTH, Y2K)
    ev = run(p, s, clock, 40)
    assert said(ev) == [
        ("별사탕", "부스 추웠당"),
        ("0000", "난로 있음"),
        ("별사탕", "고장"),
        ("0000", "4일 남음"),
    ]
    assert isinstance(ev[0], NpcTypingEvent) and ev[0].typing
    assert [ln.text for ln in s.chat_log] == ["부스 추웠당", "난로 있음", "고장", "4일 남음"]
    assert run(p, s, clock, 60) == []  # 한 번씩만


def test_player_talks_first(play):
    s, p, clock = play(BOOTH)
    run(p, s, clock, 5)
    s.last_said = clock.t
    s.sent_msgs["a"] = SentMessage(judged=[], started=True)
    assert said(run(p, s, clock, PLAYER_HOLD_SEC + 10)) == []  # 대답이 끝날 때까지
    s.sent_msgs["a"].done = True
    assert said(run(p, s, clock, RESUME_GAP_SEC + 12)) == [("0000", "난로 있음"), ("별사탕", "고장")]


def test_silent_while_event_runs_or_entity_present(play):
    s, p, clock = play(BOOTH)
    s.events_running.add("ev_x")
    assert run(p, s, clock, 30) == []
    s.events_running.clear()
    s.live.room.add("은하수")
    assert run(p, s, clock, 30) == []


def test_waits_for_cast_and_drops_when_someone_leaves(play):
    s, p, clock = play(BOOTH, Y2K)
    s.live.room = {"0000"}
    assert said(run(p, s, clock, 10)) == [("0000", "4일 남음")]  # 별사탕이 올 때까지 그 줄기는 기다린다
    s.live.room.add("별사탕")
    run(p, s, clock, 10)
    s.live.room.discard("별사탕")
    before = len(s.chat_log)
    assert said(run(p, s, clock, 30)) == [] and len(s.chat_log) == before


def test_stale_or_interrupted_thread_is_not_resumed(play):
    s, p, clock = play(BOOTH)
    run(p, s, clock, 5)
    s.screen = "bbs"
    run(p, s, clock, STALE_SEC + 5)
    s.screen = "chat_room"
    assert said(run(p, s, clock, 30)) == []
    s, p, clock = play(BOOTH)
    run(p, s, clock, 5)
    s.events_done.add("ev_letter")
    assert said(run(p, s, clock, 30)) == []


def test_until_night_and_condition(play):
    late = thread("ch_late", [("sysop", "a")], until="23:10")
    other = thread("ch_n2", [("sysop", "b")], night="n2")
    cond = thread("ch_cond", [("sysop", "{handle}님 자요?")], when={"time_gte": "23:30"})
    s, p, clock = play(late, other, cond)
    s.tick(20)
    assert run(p, s, clock, 20) == []
    s.tick(15)
    assert said(run(p, s, clock, 20)) == [("0000", "철수님 자요?")]


def test_schema_rejects_speaker_outside_cast():
    with pytest.raises(ValueError):
        thread("ch_bad", [("sysop", "a"), ("britpop", "b")], cast=["sysop"])


def test_real_content_chatter_is_valid():
    bundle, report = validate_content(default_content_dir())
    assert bundle is not None, report.render()
