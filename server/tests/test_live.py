"""실제 플레이 규칙 판정 연결 (입장·퇴장, 메시지, ★, 반응 이벤트, 배드 엔딩)."""

from datetime import datetime

import pytest

from app.api.models import NpcJoinEvent, NpcLeaveEvent, RuleViolationEvent, StatePatchEvent, StoryChatStep
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore
from app.game.live import LiveRules
from app.game.session import ChatLine


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.fixture
def game(content):
    s = SessionStore(content).create(difficulty="normal")
    s.signup("김철수", "철수★")
    s.connect()
    s.screen = "chat_room"
    runner = EventRunner(content)
    return s, runner, LiveRules(content, runner)


def _at(s, hhmm, day_offset=0):
    h, m = (int(x) for x in hhmm.split(":"))
    base = s.clock.night.start
    t = base.replace(hour=h, minute=m)
    if h < 12:
        t = t.replace(day=base.day + 1)
    s.clock.set_time(t)


def _to_act3(s):
    while s.act < 3:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()


def _rules(events):
    return [e.rule_no for e in events if isinstance(e, RuleViolationEvent)]


def test_presence_join_and_leave(game):
    s, _, live = game
    _at(s, "23:00")
    out = live.tick(s)
    joined = {e.handle for e in out if isinstance(e, NpcJoinEvent)}
    assert "sysop" not in joined and joined  # 대화명으로 보낸다
    _at(s, "03:45")
    out = live.tick(s)
    assert any(isinstance(e, NpcLeaveEvent) for e in out)


def test_saying_real_name_violates_r4_and_unlocks_reaction_clue(game):
    s, _, live = game
    s.letters.append("v1")
    out = live.on_message(s, "room", "내 이름 김철수야", None)
    assert 4 in _rules(out)
    assert "c_react_entity" in s.clues


def test_no_violation_before_letter(game):
    s, _, live = game
    assert live.on_message(s, "room", "김철수임", None) == []


def test_talking_after_222_entry_violates_r3_and_entity_answers(game, content):
    s, runner, live = game
    s.letters.append("v1")
    _at(s, "02:22")
    s.events_done.add("ev_222")
    live.tick(s, runner._step(s, "ev_222", {"system_msg": "*** 은하수 님이 입장하셨습니다 ***"}))
    out = live.on_message(s, "room", "누구야", None)
    assert 3 in _rules(out)
    lines = [e for e in out if isinstance(e, StoryChatStep)]
    assert lines and lines[0].npc == "entity_222"
    assert lines[0].line in content.characters["entity_222"].lines["reactions"]


def test_greeting_timeout_violates_r7_with_chulgeun_whisper(game):
    s, _, live = game
    s.letters += ["v1", "v2"]
    _at(s, "23:30")
    live.tick(s)
    assert s.live.greet_due
    for h in s.live.greet_due:
        s.live.greet_due[h] = 0.0  # 제한 시간이 지났다
    out = live.tick(s)
    assert 7 in _rules(out)
    whispers = [e for e in out if isinstance(e, StoryChatStep) and e.channel == "whisper"]
    assert whispers and whispers[0].npc == "chulgeun"


def test_greeting_in_time_is_fine(game):
    s, _, live = game
    s.letters += ["v1", "v2"]
    _at(s, "23:30")
    live.tick(s)
    live.on_message(s, "room", "안녕하세요", None)
    for h in s.live.greet_due:
        s.live.greet_due[h] = 0.0
    assert 7 not in _rules(live.tick(s))


def test_star_missing_30_minutes_after_v3_violates_r9(game, content):
    s, _, live = game
    s.letters += ["v1", "v2", "v3"]
    live.on_handle(s, "철수")
    _to_act3(s)
    v3 = next(v for v in content.rules.versions if v.id == "v3")
    s.clock.set_time(datetime.fromisoformat(v3.received.at))
    assert 9 not in _rules(live.tick(s))
    s.clock.set_time(datetime.fromisoformat(v3.received.at).replace(minute=59))
    assert 9 in _rules(live.tick(s))


def test_star_is_not_missed_at_home_on_the_last_night(game):
    s, _, live = game
    s.letters += ["v1", "v2", "v3"]
    live.on_handle(s, "철수")
    while s.act < 4:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    s.live.room.clear()
    s.live.scheduled.clear()
    out = live.tick(s)  # 19:00, 방에는 아무도 없다
    assert 9 not in _rules(out)
    assert not any(isinstance(e, StoryChatStep) for e in out)


def test_words_said_before_the_star_stay_the_players(game):
    s, _, live = game
    s.handle = "철수"
    s.chat_log += [ChatLine("철수", "안녕하세용"), ChatLine("브릿팝", "왔냐", "whisper", "철수")]
    live.on_handle(s, "철수★")
    assert s.chat_log[0].speaker == "철수★"
    assert s.chat_log[1].heard_by("철수★") and s.chat_log[1].speaker == "브릿팝"


def test_star_kept_is_fine(game, content):
    s, _, live = game
    s.letters += ["v1", "v2", "v3"]
    _to_act3(s)
    v3 = next(v for v in content.rules.versions if v.id == "v3")
    s.clock.set_time(datetime.fromisoformat(v3.received.at).replace(minute=59))
    assert 9 not in _rules(live.tick(s))


def test_repeated_violations_reach_bad_ending(game, content):
    s, _, live = game
    s.letters.append("v1")
    need = content.difficulty.modes["normal"].bad_ending.total_violations_gte
    out = []
    for _ in range(need):
        out = live.on_message(s, "room", "김철수", None)
        if s.ending:
            break
    assert s.ending == "bad" and not s.connected
    assert any(isinstance(e, StatePatchEvent) and e.patch.ending == "bad" for e in out)


def test_violation_while_entity_offline_is_remembered_at_next_222(game):
    s, _, live = game
    s.letters.append("v1")
    _at(s, "23:30")
    out = live.on_message(s, "room", "김철수", None)
    assert 4 in _rules(out) and not [e for e in out if isinstance(e, StoryChatStep)]
    assert s.scheduled_222 == ["ev_entity_remembers"]
    _at(s, "02:22")
    s.events_done.add("ev_222")
    later = live.tick(s)
    said = [e.line for e in later if isinstance(e, StoryChatStep)]
    assert said == ["또."] and s.scheduled_222 == []


def test_people_who_came_in_together_count_as_one_missed_greeting(game):
    s, _, live = game
    s.letters = ["v2"]
    live._join(s, "별사탕", announce=False)
    live._join(s, "브릿팝", announce=False)
    s.live.greet_due = dict.fromkeys(s.live.greet_due, 0.0)
    out = live._greeting_timeouts(s)
    assert s.rule_state.counted_total == 1 and not s.rule_state.pending_greetings
    assert len([e for e in out if isinstance(e, StoryChatStep)]) == 1
    assert live._greeting_timeouts(s) == []
