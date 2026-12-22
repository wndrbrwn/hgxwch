"""스토리 디렉터: 막힘 힌트, 선택 근거 로그, 막 끝 안전장치."""

import pytest

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore, StoryDirector
from app.game.director import distance


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def new(content, difficulty="normal"):
    s = SessionStore(content).create(difficulty=difficulty)
    s.signup("김철수", "철수★")
    s.connect()
    return s, StoryDirector(content), EventRunner(content)


def test_no_hint_before_threshold(content):
    s, d, _ = new(content)
    d.stuck_minutes(s)
    s.tick(59)
    assert d.poll(s) is None


def test_hint_after_threshold_picks_closest_clue_and_logs(content):
    s, d, _ = new(content)
    d.stuck_minutes(s)
    s.tick(60)
    h = d.poll(s)
    assert h is not None and h.level == 1 and h.channel == "npc"
    assert h.clue_id in {"c_last_login", "c_eunhasu_letter_post", "c_hoff_comment"}
    (log,) = s.director_log
    assert log.kind == "hint" and log.target == h.clue_id and log.candidates


def test_story_mode_uses_shorter_threshold(content):
    s, d, _ = new(content, "story")
    d.stuck_minutes(s)
    s.tick(30)
    assert d.poll(s) is not None


def test_nightmare_gives_no_hints(content):
    s, d, _ = new(content, "nightmare")
    d.stuck_minutes(s)
    s.tick(240)
    assert d.poll(s) is None


def test_hint_escalates_to_bbs_then_resets_on_progress(content):
    s, d, _ = new(content, "story")
    d.stuck_minutes(s)
    s.tick(30)
    first = d.poll(s)
    s.tick(30)
    second = d.poll(s)
    assert second.clue_id == first.clue_id and second.level == 2
    assert second.channel == "bbs" and second.post_id
    s.tick(10)
    assert d.poll(s) is None  # 힌트 직후에는 다시 임계만큼 기다린다


def test_reading_post_unlocks_clue_and_resets_timer(content):
    s, d, _ = new(content)
    d.stuck_minutes(s)
    s.tick(50)
    s.read_posts.add("bbs_a1_meetup_vote")
    assert d.sync_clues(s) == ["c_hoff_comment"]
    s.tick(30)
    assert d.poll(s) is None


def test_distance_counts_unmet_leaves_and_rejects_unknown(content):
    s, _, _ = new(content)
    assert distance({"all": [{"clue": "a"}, {"flag": "b"}]}, s) == 2
    assert distance({"any": [{"clue": "a"}, {"flag": "b"}]}, s) == 1
    assert distance({"rule_note_mark_unknown": ["r4"]}, s) >= 10**6


def test_hint_text_never_carries_truth(content):
    """힌트는 단서 이름만 가리킨다. 진상 문서의 핵심 단어가 새지 않는다."""
    s, d, _ = new(content, "story")
    d.stuck_minutes(s)
    s.tick(30)
    h = d.poll(s)
    assert "아무도" not in h.topic and "02:22" not in h.topic


def _finish_act(content, act_no: int) -> tuple:
    """플레이어가 힌트를 따라 읽기만 하는 완주 시뮬레이션. 막 끝 안전장치까지 쓴다."""
    s, d, runner = new(content, "story")
    while s.act < act_no:
        s.advance_night()
    guard = 0
    while s.act == act_no:
        guard += 1
        assert guard < 200
        if not s.connected:
            s.connect() if s.screen == "modem" else None
        while not s.clock.night_over:
            s.tick(10)
            runner.poll(s)
            d.sync_clues(s)
            h = d.poll(s)
            if h and h.post_id:  # 힌트를 따라 게시글을 연다
                s.read_posts.add(h.post_id)
                d.sync_clues(s)
        for ev_id in d.safety_events(s):
            runner.fire(s, ev_id)
        if d.act_complete(s) or s.clock.is_last_night or s.clock.night.id == _last_night(content, act_no):
            break
        s.advance_night()
        s.connect()
    return s, d


def _last_night(content, act_no):
    return content.acts[f"act{act_no}"].all_nights[-1].id


@pytest.mark.parametrize("act_no", [1, 2, 3])
def test_every_act_completes_with_hints_only(content, act_no):
    s, d = _finish_act(content, act_no)
    assert d.act_complete(s), f"act{act_no} 완료 조건 미충족: flags={s.flags} clues={sorted(s.clues)}"


def test_safety_net_fires_when_act_event_missed(content):
    """1막 완료 이벤트가 안 돌았어도, 마지막 밤 끝에 안전장치가 모자란 이벤트를 고른다."""
    s, d, runner = new(content, "story")
    s.clock.set_time(s.clock.night.end)
    assert d.safety_events(s) != [] or d.act_complete(s)
    for ev_id in d.safety_events(s):
        runner.fire(s, ev_id)
    assert any(log.kind == "safety" for log in s.director_log) or d.act_complete(s)


def test_daytime_between_nights_is_not_time_spent_stuck(content):
    s, d, _ = new(content)
    d.stuck_minutes(s)
    s.advance_night()
    s.connect()
    assert d.poll(s) is None and d.stuck_minutes(s) < 1
