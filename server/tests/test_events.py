"""1막 스크립트 이벤트: 00:00 HGXWCH 편지, 02:22 접속."""

import pytest

from app.api.models import ClueUnlockedEvent, NpcMessageEvent, StatePatchEvent, SystemEvent
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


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
    texts = [e.text for e in ev if isinstance(e, SystemEvent)]
    assert texts[0] == "*** HGXWCH 님이 입장하셨습니다 ***" and "퇴장" in texts[-1]
    (msg,) = [e for e in ev if isinstance(e, NpcMessageEvent)]
    assert msg.handle == "HGXWCH" and msg.chunk.startswith("이 편지는 영국에서")
    assert s.letters == ["v1"] and "c_letter_v1" in s.clues
    assert s.clock.countdown_seconds() == 96 * 3600
    assert any(isinstance(e, ClueUnlockedEvent) for e in ev)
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
    texts = [e.text for e in ev if isinstance(e, SystemEvent)]
    assert texts == ["*** 은하수 님이 입장하셨습니다 ***", "*** 은하수 님이 퇴장하셨습니다 ***"]
    (msg,) = [e for e in ev if isinstance(e, NpcMessageEvent)]
    assert msg.handle == "은하수" and msg.chunk == "너 본명이 뭐야."
    steps = [e.step for e in ev if e.type == "event"]
    assert steps[0] == "fx_ramp" and "audio_duck" in steps and "audio_release" in steps
    assert "c_entity_first" in s.clues
    assert s.clock.iso().endswith("T02:22:00") or s.clock.now.strftime("%H:%M") >= "02:22"


def test_not_polled_when_disconnected(content):
    s = SessionStore(content).create()
    assert EventRunner(content).poll(s) == []
