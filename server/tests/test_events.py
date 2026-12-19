"""1막 스크립트 이벤트: 00:00 HGXWCH 편지, 02:22 접속."""

import pytest

from app.api.models import StatePatchEvent
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def steps(ev, name):
    return [e for e in ev if getattr(e, "step", None) == name]


@pytest.fixture
def play(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수★")
    s.connect()
    return s, EventRunner(content)


def test_nothing_before_midnight(play):
    s, runner = play
    s.tick(30)  # 23:30
    assert runner.poll(s) == [] and not s.letters and s.clock.countdown_seconds() is None


def test_letter_arrives_at_midnight(play):
    s, runner = play
    s.tick(60)  # 00:00
    ev = runner.poll(s)
    texts = [e.text for e in steps(ev, "system_msg")]
    assert texts[0] == "*** HGXWCH 님이 입장하셨습니다 ***" and "퇴장" in texts[-1]
    (msg,) = steps(ev, "chat")
    assert msg.npc == "hgxwch" and msg.scripted and msg.line.startswith("이 편지는 영국에서")
    assert [getattr(e, "step", e.type) for e in ev].index("typing") < [
        getattr(e, "step", e.type) for e in ev
    ].index("chat")
    assert s.letters == ["v1"] and "c_letter_v1" in s.clues
    assert s.clock.countdown_seconds() == 96 * 3600
    assert [e.clue_id for e in steps(ev, "clue")] == ["c_letter_v1"]
    assert [e.version for e in steps(ev, "letter")] == ["v1"]
    assert isinstance(ev[-1], StatePatchEvent) and ev[-1].patch.letters == ["v1"]


def test_each_event_fires_once(play):
    s, runner = play
    s.tick(60)
    assert runner.poll(s)
    assert runner.poll(s) == []
    assert s.letters == ["v1"]


def test_early_letter_after_20_messages(play):
    s, runner = play
    s.tick(50)  # 23:50
    assert runner.poll(s) == []
    s.messages_sent = 20
    assert runner.poll(s) and s.letters == ["v1"]
    assert s.clock.iso().endswith("T00:00:00")  # force_clock


def test_222_enters_and_asks_name(play):
    s, runner = play
    s.tick(60)
    runner.poll(s)
    s.tick(150)  # 02:30 근처 (02:22 지남)
    ev = runner.poll(s)
    texts = [e.text for e in steps(ev, "system_msg")]
    assert texts == ["*** 은하수 님이 입장하셨습니다 ***", "*** 은하수 님이 퇴장하셨습니다 ***"]
    (msg,) = steps(ev, "chat")
    assert msg.npc == "entity_222" and msg.line == "너 본명이 뭐야."
    names = [getattr(e, "step", e.type) for e in ev]
    assert names.index("fx_ramp") < names.index("chat")  # 효과가 먼저 서서히 오른다
    assert "audio_duck" in names and "audio_release" in names and "mirror_typing" in names
    (ramp,) = steps(ev, "fx_ramp")
    assert ramp.sec >= 3  # 서서히 올린다 (깜짝 연출 금지)
    assert "c_entity_first" in s.clues
    assert s.clock.iso().endswith("T02:22:00") or s.clock.now.strftime("%H:%M") >= "02:22"


def test_not_polled_when_disconnected(content):
    s = SessionStore(content).create()
    assert EventRunner(content).poll(s) == []


def test_story_events_serialize_per_shared_spec(play):
    s, runner = play
    s.tick(60)
    s.tick(150)
    ev = runner.poll(s)
    dumped = [e.model_dump(mode="json", by_alias=True, exclude_none=True) for e in ev]
    assert all(d["type"] in ("event", "state_patch") for d in dumped)
    mirror = next(d for d in dumped if d.get("step") == "mirror_typing")
    assert mirror["while"] == "player_typing"


def test_mom_voice_is_scripted_and_quiet(play):
    s, runner = play
    s.tick(130)  # 01:10, ev_mom_voice (01:05)
    ev = runner.poll(s)
    assert [e.name for e in steps(ev, "sfx")] == ["door_knock_soft"]
    assert [e.text for e in steps(ev, "offscreen_voice")] == ["전화 오래 쓰지 마."]


# --- 비밀번호 퍼즐 ---


def _act2_session(content):
    from app.game import PuzzleJudge

    s = SessionStore(content).create()
    s.signup("김철수", "철수★")
    s.connect()
    runner = EventRunner(content)
    while s.act < 2:  # 2막 첫 밤까지
        s.clock.advance(10_000)
        s.clock.next_night()
    return s, runner, PuzzleJudge(content, runner)


def test_secret_board_needs_homepage_first(content):
    s, _, judge = _act2_session(content)
    assert judge.submit(s, "homepage_secret", "1004") == (False, [])
    assert "homepage_secret" not in s.areas


def test_wrong_password_changes_nothing_but_count(content):
    s, _, judge = _act2_session(content)
    s.areas.add("homepage_galaxy")
    assert judge.submit(s, "homepage_secret", "0000") == (False, [])
    assert s.wrong_passwords == {"homepage_secret": 1} and "homepage_secret" not in s.areas


def test_secret_board_opens_once(content):
    s, runner, judge = _act2_session(content)
    s.areas.add("homepage_galaxy")
    ok, ev = judge.submit(s, "homepage_secret", " 1004 ")
    assert ok and "homepage_secret" in s.areas and "c_seven_houses" in s.clues
    assert [e.clue_id for e in steps(ev, "clue")] == ["c_seven_houses"]
    assert ev[-1].patch.unlocked_areas == ["homepage_galaxy", "homepage_secret"]
    assert judge.submit(s, "homepage_secret", "1004") == (True, [])


def test_dawn_archive_password(content):
    s, _, judge = _act2_session(content)
    assert judge.submit(s, "dawn_archive", "0412")[0] is False  # 자료실이 열리기 전
    s.areas.add("dawn_archive")
    assert judge.submit(s, "dawn_archive", "0000") == (False, [])
    assert judge.submit(s, "dawn_archive", "0412") == (True, [])
    assert "dawn_archive_open" in s.flags
