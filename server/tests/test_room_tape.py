"""동생 방 영상: 2막 40초 한가운데 → 3막 55초 문 쪽 → 3막 n4 문 앞 이벤트·4막 70초 문 앞 + 빛."""

import pytest

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore, room_tape


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def _session(content, act: int):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    s.connect()
    while s.act < act:
        s.clock.advance(10_000)
        s.clock.next_night()
    return s


def _play(runner, s):
    before = s.counters.get(room_tape.VIEWS, 0)
    ev = runner.act_on(s, "player_action", action="play_video", target="vhs_room")
    room_tape.count_view(s, before)
    return room_tape.tape_step(s, ev)


def test_act2_is_forty_seconds_center_and_counts_every_view(content):
    s = _session(content, 2)
    runner = EventRunner(content)
    for n in (1, 2, 3):
        step = _play(runner, s)
        assert (step.duration_sec, step.camera, step.door_light) == (40, "center", False)
        assert s.counters[room_tape.VIEWS] == n  # 콘텐츠 set_counter와 겹쳐 두 번 세지 않는다
    assert "c_room_video" in s.clues


def test_act3_moves_toward_door_then_door_event_on_n4(content):
    s = _session(content, 3)
    runner = EventRunner(content)
    s.counters[room_tape.VIEWS] = 2
    step = _play(runner, s)
    if s.night == "n4":
        assert (step.camera, step.door_light, step.duration_sec) == ("at_door", True, 70)
    else:
        assert (step.duration_sec, step.camera) == (55, "toward_door")
    while s.night != "n4":
        s.clock.advance(10_000)
        s.clock.next_night()
    step = _play(runner, s)
    assert (step.duration_sec, step.camera, step.door_light, step.event_id) == (
        70,
        "at_door",
        True,
        "ev_room_video_door",
    )


def test_act4_is_at_door_with_light(content):
    s = _session(content, 4)
    step = _play(EventRunner(content), s)
    assert (step.camera, step.door_light) == ("at_door", True)


def test_counter_condition_and_effect(content):
    s = _session(content, 2)
    from app.game.events import _holds

    assert not _holds({"counter_gte": {"x": 1}}, s, set())
    s.counters["x"] = 1
    assert _holds({"counter_gte": {"x": 1}}, s, set())


def test_set_npc_mode_timestamp_effect(content):
    from app.game import EventRunner as Runner

    s = _session(content, 3)
    Runner(content)._effect(s, "ev_x", {"set_npc_mode": {"npc": "dawn3am", "timestamp": "97/12/21"}})
    assert s.npc_stamps == {"dawn3am": "97/12/21"}
    Runner(content)._effect(s, "ev_y", {"set_npc_mode": {"npc": "eunhasu", "mode": "offline_full"}})
    assert "eunhasu" not in s.npc_stamps


def test_reading_byeol_post_opens_homepage_hint(content):
    """act2 ev_homepage_open: 별사탕의 '1004' 글을 읽으면 홈페이지 주소를 알려 준다 (read_post 조건)."""
    s = _session(content, 2)
    runner = EventRunner(content)
    s.clock.advance(5)
    runner.poll(s)
    assert "homepage_galaxy" not in s.areas
    s.read_posts.add("bbs_a1_byeol_worried")
    runner.poll(s)
    assert "homepage_galaxy" not in s.areas  # 별사탕은 23:10에 들어온다. 없는 사람이 말하지 않는다
    s.clock.advance(10)
    ev = runner.poll(s)
    assert "homepage_galaxy" in s.areas
    assert any("GO HOME" in (getattr(e, "line", "") or "") for e in ev)


def test_middle_night_ends_on_room_screen(content):
    """3막 n3처럼 막의 마지막이 아닌 밤도 04:00이면 밤 끝 이벤트가 한 번 돈다."""
    s = _session(content, 3)
    runner = EventRunner(content)
    assert s.night == "n3"
    assert runner.night_end(s) == []  # 아직 밤 중
    s.clock.advance(10_000)
    ev = runner.night_end(s)
    assert "ev_night_end_3" in s.events_done
    assert any(
        getattr(getattr(e, "step", None), "name", None) == "room_vhs"
        or getattr(e, "name", None) == "room_vhs"
        for e in ev
    ), ev
    assert runner.night_end(s) == []  # 한 번만


def test_act4_reaches_midnight_choice_in_pcbang(content):
    """4막: 20:30에 집을 나서 PC방 장면이 되고, 23번 자리 뒤 자정 선택지가 뜬다."""
    s = _session(content, 4)
    runner = EventRunner(content)
    steps = []
    for _ in range(40):
        steps += runner.poll(s)
        s.clock.advance(10)
    assert s.scene == "sc_pcbang"
    assert s.screen == "offline"
    names = [getattr(e, "step", None) for e in steps]
    assert "offscreen_voice" in names
    assert "choice" in names
    assert {"ev_leave_home", "ev_midnight", "ev_after_midnight"} <= s.events_done
    # 선택지는 정전 뒤 장면보다 먼저
    first_after = next(i for i, e in enumerate(steps) if getattr(e, "event_id", "") == "ev_after_midnight")
    assert names.index("choice") < first_after
