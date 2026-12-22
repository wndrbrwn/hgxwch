"""연출 시계: 대사는 한 줄씩 실제 속도로, 연출이 도는 동안 게임 시계는 멈추고, 연출끼리 겹치지 않는다."""

from types import SimpleNamespace

import pytest

from app.api import routes
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.fixture
def play(content, monkeypatch):
    """실제 1초마다 이벤트를 확인하는 서버처럼 돌린다."""
    clock = [1000.0]
    monkeypatch.setattr(routes.time, "monotonic", lambda: clock[0])
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    s.connect()
    s.move("club")
    s.move("chat_room")
    runner = EventRunner(content)
    req = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(clock_scale=0.2, events=runner)))

    def run(sec):
        out = []
        for _ in range(sec):
            clock[0] += 1
            routes._sync_clock(req, s)
            s.last_stream = clock[0]
            out += [(clock[0], s.clock.now, e) for e in runner.poll(s)]
        return out

    run(1)
    return s, run


def _at(s, hhmm):
    h, m = (int(x) for x in hhmm.split(":"))
    s.clock.advance(((h * 60 + m - 23 * 60) % 1440) - (s.clock.now - s.clock.night.start).seconds / 60)


def test_222_waits_for_the_player_in_real_seconds(play):
    s, run = play
    s.events_done |= {"ev_hgxwch_first_join", "ev_mom_voice"}
    _at(s, "02:22")
    out = run(90)
    texts = [(t, now, getattr(e, "text", getattr(e, "line", ""))) for t, now, e in out]
    asked = next(x for x in texts if x[2] == "너 본명이 뭐야.")
    left = next(x for x in texts if "퇴장" in str(x[2]))
    assert 38 <= left[0] - asked[0] <= 48  # 난이도 보통 40초. 예전에는 실제 3초 만에 나갔다
    assert asked[1] == left[1]  # 그동안 시계는 02:22에 멈춰 있다
    assert "ev_222" in s.events_done


def test_typing_comes_before_the_line_and_lines_are_spaced(play):
    s, run = play
    _at(s, "23:20")
    out = [(t, e.step) for t, _, e in run(30) if getattr(e, "type", "") == "event"]
    typing = next(t for t, step in out if step == "typing")
    chat = next(t for t, step in out if step == "chat")
    assert chat > typing
    lines = [t for t, step in out if step in ("system_msg", "chat")]
    assert all(b > a for a, b in zip(lines, lines[1:], strict=False))


def test_only_one_scene_plays_at_a_time(play):
    s, run = play
    s.events_done.add("ev_hgxwch_first_join")
    _at(s, "02:22")  # 01:05의 엄마 목소리도 아직 안 나왔다
    ids = [e.event_id for _, _, e in run(120) if getattr(e, "event_id", None)]
    order = [i for n, i in enumerate(ids) if n == 0 or ids[n - 1] != i]
    assert len(order) == len(set(order)) and {"ev_mom_voice", "ev_222"} <= set(order)
