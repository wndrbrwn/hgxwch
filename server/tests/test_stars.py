"""3막 ★: 회원들이 대화명에 ★을 붙이는 순간, 화면 표시, 규칙 9 판정이 서로 맞는지."""

from datetime import timedelta
from types import SimpleNamespace

import pytest

from app.api.models import NpcMessageEvent
from app.api.routes import _canonical_to, _shown
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore
from app.game.live import LiveRules


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def _night(content, night):
    s = SessionStore(content).create()
    s.signup("김철수", "철수★")
    while s.night != night:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    s.connect()
    s.move("club")
    s.move("chat_room")
    s.live.room |= {"별사탕", "브릿팝", "0000", "새벽세시"}
    return s


def _to(s, runner, minutes):
    s.clock.set_time(s.clock.night.start + timedelta(minutes=minutes))
    return runner.poll(s)


def test_members_put_on_stars_during_the_third_night(content):
    s, runner = _night(content, "n3"), EventRunner(content)
    _to(s, runner, 16)
    assert s.rule_state.starred == set()
    got = _to(s, runner, 60)
    assert s.rule_state.starred == {"별사탕", "브릿팝", "0000"}  # 새벽세시는 끝까지 붙이지 않는다
    texts = [e.text for e in got if getattr(e, "step", "") == "system_msg"]
    assert any("별사탕★" in t for t in texts)
    assert {"별사탕★", "브릿팝★", "0000★", "새벽세시"} <= set(s.room_view().members)


def test_whispers_to_starred_members_are_safe(content):
    s, runner = _night(content, "n3"), EventRunner(content)
    live = LiveRules(content, runner)
    _to(s, runner, 60)
    s.letters.append("v3")
    for to in ("별사탕", "브릿팝", "0000") * 3:
        assert live.on_message(s, "whisper", "저기요", to) == []
    assert s.rule_state.violations == []
    assert live.on_message(s, "whisper", "저기요", "새벽세시")
    assert [v.rule_id for v in s.rule_state.violations] == ["r9"]


def test_leaving_the_third_night_early_does_not_lose_the_stars(content):
    s, runner = _night(content, "n4"), EventRunner(content)
    s.flags.add("n3_complete")
    runner.poll(s)
    assert s.rule_state.starred == {"별사탕", "브릿팝", "0000"}


def test_starred_name_is_shown_and_still_reachable(content):
    s = _night(content, "n4")
    s.rule_state.starred.add("별사탕")
    ev = NpcMessageEvent(handle="별사탕", channel="room", message_id="1", chunk="웅", done=True)
    assert _shown(s, [ev])[0].handle == "별사탕★" and ev.handle == "별사탕"
    req = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(content=content)))
    assert _canonical_to(req, "별사탕★") == "별사탕"
    s.scene = "sc_pcbang"  # 직접 만난 자리
    assert _shown(s, [ev])[0].handle == "별사탕"
