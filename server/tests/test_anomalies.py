"""이상현상 스케줄러: 막/밤/시각에 따른 상태 값."""

from datetime import datetime

import pytest

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import AnomalyScheduler, SessionStore


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def at(content, night: str, hhmm: str):
    """해당 밤의 hhmm 시각 세션."""
    s = SessionStore(content).create()
    while s.night != night:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    h, m = (int(x) for x in hhmm.split(":"))
    t = s.clock.now.replace(hour=h, minute=m)
    if h < 12:
        t = t.replace(day=s.clock.night.start.day + 1)
    if t > s.clock.now:
        s.clock.set_time(min(t, s.clock.night.end))
    return s


def test_act1_is_ordinary(content):
    st = AnomalyScheduler(content).state(at(content, "n1", "23:30"))
    assert st.hgxwch_count is None and st.chulgeun_greetings == () and st.chulgeun_contact
    assert st.photo_stage == "none"


def test_count_grows_seven_times_per_night(content):
    sch = AnomalyScheduler(content)
    assert sch.state(at(content, "n2", "23:30")).hgxwch_count is None
    assert sch.state(at(content, "n2", "01:10")).hgxwch_count == 7
    assert sch.state(at(content, "n3", "23:30")).hgxwch_count == 7  # 새 밤 시작, 49는 00:10 이후
    assert sch.state(at(content, "n3", "00:10")).hgxwch_count == 49
    assert sch.state(at(content, "n4", "23:40")).hgxwch_count == 343
    assert sch.state(at(content, "n5", "19:00")).hgxwch_count == 343


def test_chulgeun_greeting_persists_after_contact_lost(content):
    sch = AnomalyScheduler(content)
    n2 = sch.state(at(content, "n2", "23:30"))
    assert n2.chulgeun_contact and [g.place for g in n2.chulgeun_greetings] == ["회사"]
    n3 = sch.state(at(content, "n3", "23:30"))
    assert not n3.chulgeun_contact and [g.place for g in n3.chulgeun_greetings] == ["회사"]


def test_chulgeun_location_moves_to_player_neighborhood(content):
    sch = AnomalyScheduler(content)
    n4 = sch.state(at(content, "n4", "23:30"), neighborhood="봉천동")
    assert [g.place for g in n4.chulgeun_greetings] == ["회사", "PC방", "집", "봉천동 반지하"]
    raw = sch.state(at(content, "n4", "23:30"))
    assert raw.chulgeun_greetings[-1].place == "{player_neighborhood} 반지하"
    assert datetime.fromisoformat(n4.chulgeun_greetings[0].at).hour == 9


def test_photo_stages_progress(content):
    sch = AnomalyScheduler(content)
    assert sch.state(at(content, "n2", "23:30")).photo_stage == "none"
    assert sch.state(at(content, "n2", "23:45")).photo_stage == "back_small"
    assert sch.state(at(content, "n3", "23:30")).photo_stage == "back_small"
    assert sch.state(at(content, "n3", "00:40")).photo_stage == "album_past"
    n4 = sch.state(at(content, "n4", "00:30"))
    assert n4.photo_stage == "lens_front" and n4.photo_background_is_player_room
    assert sch.state(at(content, "n5", "19:30")).photo_stage == "all_faces"


def test_state_does_not_mutate_session(content):
    s = at(content, "n4", "00:30")
    before = (s.flags.copy(), s.clues.copy(), s.clock.now)
    AnomalyScheduler(content).state(s)
    assert (s.flags, s.clues, s.clock.now) == before
