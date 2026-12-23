"""1막 스크립트 이벤트: HGXWCH 편지(시각은 content when, 시계는 00:00으로), 02:22 접속."""

from datetime import timedelta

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


def _minutes(hhmm: str) -> int:
    """밤 시작(23:00)부터 몇 분 뒤인지."""
    h, m = map(int, hhmm.split(":"))
    return (h * 60 + m - 23 * 60) % 1440


@pytest.fixture(scope="module")
def letter_when(content):
    """편지 조건 (content가 기준). 반환: (정시 도착, 이른 도착 메시지 수, 이른 도착 시각)."""
    (event,) = [e for e in content.acts["act1"].events if e.id == "ev_hgxwch_first_join"]
    on_time, early = event.when["any"]
    sent, at = early["all"]
    return on_time["time_gte"], sent["messages_sent_gte"], at["time_gte"]


def test_nothing_before_letter_time(play, letter_when):
    s, runner = play
    s.tick(_minutes(letter_when[0]) - 1)  # 편지 시각 1분 전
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


def test_early_letter_after_enough_messages(play, letter_when):
    on_time, sent, at = letter_when
    assert _minutes(at) < _minutes(on_time)
    s, runner = play
    s.tick(_minutes(at))
    s.messages_sent = sent - 1
    assert runner.poll(s) == []
    s.messages_sent = sent
    assert runner.poll(s) and s.letters == ["v1"]
    assert s.clock.iso().endswith("T00:00:00")  # force_clock


def play_out(s, runner, minutes=3):
    """시계를 조금씩 흘리며 연출이 끝날 때까지 모은다."""
    ev = runner.poll(s)
    for _ in range(minutes * 2):
        s.clock.advance(0.5)
        ev += runner.poll(s)
    return ev


def test_222_enters_and_asks_name(play):
    s, runner = play
    s.tick(60)
    runner.poll(s)
    s.tick(150)  # 02:30 근처 (02:22 지남)
    ev = play_out(s, runner)
    texts = [e.text for e in steps(ev, "system_msg") if e.event_id == "ev_222"]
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
    ev = play_out(s, runner)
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


def test_full_width_digits_open_the_secret_board(content):
    s, _, judge = _act2_session(content)
    s.areas.add("homepage_galaxy")
    ok, _ = judge.submit(s, "homepage_secret", "１００４")
    assert ok and "homepage_secret" in s.areas


def test_dawn_archive_password(content):
    s, _, judge = _act2_session(content)
    assert judge.submit(s, "dawn_archive", "0412")[0] is False  # 자료실이 열리기 전
    s.areas.add("dawn_archive")
    assert judge.submit(s, "dawn_archive", "0000") == (False, [])
    assert judge.submit(s, "dawn_archive", "0412") == (True, [])
    assert "dawn_archive_open" in s.flags


# --- 페이싱: delay_sec와 wait_player ---


def names(ev):
    return [getattr(e, "step", e.type) for e in ev]


def test_222_steps_are_paced_by_game_clock(play):
    s, runner = play
    s.tick(60)
    runner.poll(s)
    s.tick(142)  # 02:22
    ev = runner.poll(s)
    # 입장 메시지까지만 나오고, delay_sec 3 뒤에 대사가 온다
    ev222 = [e for e in steps(ev, "system_msg") if e.event_id == "ev_222"]
    assert [e.text for e in ev222] == ["*** 은하수 님이 입장하셨습니다 ***"]
    assert not steps(ev, "chat") and "ev_222" not in s.events_done
    assert runner.poll(s) == []  # 시계가 그대로면 아무것도 안 나온다
    s.clock.advance(0.1)  # 6초
    ev = runner.poll(s)
    assert [e.line for e in steps(ev, "chat")] == ["너 본명이 뭐야."]
    assert "mirror_typing" in names(ev) and "ev_222" not in s.events_done  # 아직 플레이어를 기다린다


def test_wait_player_holds_until_player_speaks(play):
    s, runner = play
    s.tick(60)
    runner.poll(s)
    s.tick(142)
    runner.poll(s)
    s.clock.advance(0.1)
    runner.poll(s)
    s.clock.advance(0.2)  # 12초: 제한(보통 40초) 전
    assert runner.poll(s) == []
    s.messages_sent += 1  # 플레이어가 입력
    ev = runner.poll(s)
    assert [e.text for e in steps(ev, "system_msg")] == ["*** 은하수 님이 퇴장하셨습니다 ***"]
    assert "ev_222" in s.events_done and "c_entity_first" in s.clues


def test_wait_player_times_out(play):
    s, runner = play
    s.tick(60)
    runner.poll(s)
    s.tick(142)
    runner.poll(s)
    s.clock.advance(0.1)
    runner.poll(s)
    s.clock.advance(1)  # 60초 > 40초
    ev = runner.poll(s)
    assert "퇴장" in steps(ev, "system_msg")[0].text and "ev_222" in s.events_done


def test_order_letter_then_222_and_effects_after_finish(play):
    s, runner = play
    s.tick(60)
    first = runner.poll(s)
    assert [e.version for e in steps(first, "letter")] == ["v1"] and not steps(first, "chat")[1:]
    s.tick(142)
    second = runner.poll(s)
    assert "letter" not in names(second)
    assert "c_entity_first" not in s.clues  # 효과는 연출이 끝나야 적용된다


def test_night_end_flushes_pending_playback(play):
    s, runner = play
    s.tick(60)
    runner.poll(s)
    s.tick(142)
    runner.poll(s)
    s.clock.advance(10_000)  # 밤이 끝남
    ev = runner.poll(s)
    assert "ev_222" in s.events_done and steps(ev, "chat")
    assert not s.playbacks


def test_player_triggered_event_is_not_paced(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수★")
    s.connect()
    while s.act < 2:
        s.clock.advance(10_000)
        s.clock.next_night()
    runner = EventRunner(content)
    assert not s.playbacks
    runner.trigger(s, "none", "x")
    assert not s.playbacks


def _to_act(s, act_no):
    while s.act < act_no:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    s.connected = True


def test_saved_log_command_unlocks_clue(play):
    s, runner = play
    runner.act_on(s, "player_command", command="/저장로그")
    assert "c_saved_typo_log" in s.clues
    assert "ev_saved_typo_log" in s.events_done


def test_unrelated_command_does_nothing(play):
    s, runner = play
    assert runner.act_on(s, "player_command", command="/정보", target="sysop") == []
    assert "c_saved_typo_log" not in s.clues


def test_reverse_play_london_wav_in_act2(play):
    s, runner = play
    _to_act(s, 2)
    assert runner.act_on(s, "player_action", action="play", target="wav_london") == []
    out = runner.act_on(s, "player_action", action="reverse_play", target="wav_london")
    assert out and "ev_london_reversed" in s.events_done


def test_notebook_corner_zoom_gives_pager_number_only_on_corner(play):
    s, runner = play
    _to_act(s, 4)
    s.scene = "sc_pcbang"
    runner.act_on(s, "player_action", action="zoom", target="notebook_page", region="middle")
    assert "c_pager_number" not in s.clues
    runner.act_on(s, "player_action", action="zoom", target="notebook_page", region="corner")
    assert "c_pager_number" in s.clues


def test_night_bound_events_do_not_fire_on_other_nights(content, play):
    s, runner = play
    _to_act(s, 3)
    assert s.night == "n3"
    s.clock.set_time(s.clock.night.end)
    runner.poll(s)
    n4 = {e.id for e in content.acts["act3"].events if e.night == "n4"}
    assert not (n4 & (s.events_done | s.events_running))


def test_quit_before_222_starts_222_and_blocks(play):
    s, runner = play
    interrupted, lines = runner.quit(s)
    assert interrupted and lines == []
    assert "ev_222" in s.events_running | s.events_done


def test_quit_after_night_runs_night_end_effects(play):
    s, runner = play
    s.clock.set_time(s.clock.night.end)
    interrupted, lines = runner.quit(s)
    assert not interrupted and lines
    assert "act1_complete" in s.flags


def _night_at(s, hhmm):
    h, m = (int(x) for x in hhmm.split(":"))
    start = s.clock.night.start
    t = start.replace(hour=h, minute=m)
    if t < start:
        t += timedelta(days=1)
    s.clock.set_time(t)


def test_lines_only_scripted_event_fires_on_time(play):
    s, runner = play
    _to_act(s, 2)
    _night_at(s, "01:00")
    runner.poll(s)
    assert "ev_count_7" not in s.events_done
    _night_at(s, "01:10")
    out = runner.poll(s)
    for _ in range(10):  # 앞선 이벤트의 delay를 흘려보낸다
        out += runner.poll(s)
    chats = [e for e in out if getattr(e, "step", None) == "chat" and e.npc == "sysop"]
    assert any("HGXWCH" in e.line for e in chats)
    assert "c_count_7" in s.clues


def test_effects_only_timed_event_sets_flag_in_act4(play):
    s, runner = play
    _to_act(s, 4)
    _night_at(s, "22:00")
    runner.poll(s)
    # 고백 장면이 시작되면 그날 얘기가 열린다. confront_done은 모두 말한 뒤 (test_act4_scenes)
    assert "confront_started" in s.flags and "c_notice_author" in s.clues


def test_trust_condition_and_whisper_channel(play):
    s, runner = play
    s.events_done.add("ev_222")
    s.npc_trust["dawn3am"] = 30
    out = runner.poll(s)
    whispers = [e for e in out if getattr(e, "step", None) == "chat" and e.channel == "whisper"]
    assert whispers and whispers[0].npc == "dawn3am"
    assert "c_dawn_before" in s.clues and s.npc_trust["dawn3am"] == 40


def test_act4_midnight_sends_direction_steps_and_only_visible_choices(play):
    s, runner = play
    _to_act(s, 4)
    s.traces.record(s.night, s.act, "그냥 갈까", 1500, 3.0)
    out = runner.fire(s, "ev_midnight")
    steps = [getattr(e, "step", None) for e in out]
    for name in ("narration", "laptop_clock", "laptop_screen", "choice"):
        assert name in steps
    choice = next(e for e in out if getattr(e, "step", None) == "choice")
    assert [o.id for o in choice.options] == ["mc_send", "mc_keep"]  # 고백·번호 조건 없음


def test_seat_23_sends_slow_turn_and_lights_off(play):
    s, runner = play
    _to_act(s, 4)
    out = runner.fire(s, "ev_seat_23")
    steps = [getattr(e, "step", None) for e in out]
    assert "slow_turn" in steps and "lights_off" in steps


def test_scripted_chat_carries_handle(play):
    s, runner = play
    s.events_done.add("ev_222")
    s.npc_trust["dawn3am"] = 30
    chats = [e for e in runner.poll(s) if getattr(e, "step", None) in ("chat", "typing")]
    assert chats and all(e.handle == "새벽세시" for e in chats)


def test_if_branch_and_inline_unlock_in_after_steps(play):
    s, runner = play
    _to_act(s, 2)
    s.screen = "chat_room"
    out = runner.fire(s, "ev_222_dilemma")
    assert "c_old_log_1" in s.clues  # a2_left 아님 → then 갈래
    assert any(getattr(e, "step", None) == "chat" and "재워줄" in e.line for e in out)


def test_if_branch_skipped_when_flag_set(play):
    s, runner = play
    _to_act(s, 2)
    s.flags.add("a2_left")
    runner.fire(s, "ev_222_dilemma")
    assert "c_old_log_1" not in s.clues


def test_chance_is_stable_per_session(content):
    store = SessionStore(content)
    results = set()
    for _ in range(12):
        s = store.create()
        s.signup("김철수", "철수★")
        s.connect()
        runner = EventRunner(content)
        out = runner.fire(s, "ev_mom_voice")
        again = [getattr(e, "text", None) for e in out]
        results.add("NO CARRIER" in again)
    assert results == {True, False}  # 세션마다 갈린다


def test_act1_222_outcome_silent_when_player_says_nothing(play):
    s, runner = play
    s.screen = "chat_room"
    runner.fire(s, "ev_222")
    assert "a1_silent" in s.flags and "a1_named" not in s.flags


def test_act2_outcome_left_when_not_in_room_skips_old_log(play):
    s, runner = play
    _to_act(s, 2)
    s.screen = "club"
    runner.fire(s, "ev_222_dilemma")
    assert "a2_left" in s.flags and "c_old_log_1" not in s.clues


def test_act2_outcome_not_left_when_in_room(play):
    s, runner = play
    _to_act(s, 2)
    s.screen = "chat_room"
    runner.fire(s, "ev_222_dilemma")
    assert "a2_left" not in s.flags and "c_old_log_1" in s.clues


def _steps_named(out, name):
    return [e for e in out if getattr(e, "step", None) == name]


def test_letter_v2_note_from_byeolsatang(play):
    s, runner = play
    _to_act(s, 2)
    out = runner.fire(s, "ev_letter_v2")
    (note,) = _steps_named(out, "note_from")
    assert note.handle == "별사탕" and "번호가 이상해" in note.text


def test_mod_names_reveals_player_name_fourth_and_notebook(play):
    s, runner = play
    _to_act(s, 4)
    out = runner.fire(s, "ev_mod_names")
    (lst,) = _steps_named(out, "list_reveal")
    assert lst.names[3] == "김철수" and all("{" not in n for n in lst.names)
    assert _steps_named(out, "play_audio")[0].quiet is True
    assert _steps_named(out, "vhs_still") and _steps_named(out, "text_insert")


def test_mod_preview_audio_and_focus(play):
    s, runner = play
    _to_act(s, 3)
    s.clock.set_time(s.clock.night.end)
    s.clock.next_night()  # n4
    out = runner.act_on(s, "player_action", action="preview", target="mod222")
    assert _steps_named(out, "play_audio")[0].asset == "mod222_preview"
    assert _steps_named(out, "room_vhs_focus")[0].target == "cassette_label"


def test_input_prefill_uses_filtered_trace_only(play):
    s, runner = play
    _to_act(s, 3)
    s.traces.record(s.night, s.act, "김철수 전화번호 010-1234-5678", 900, 3.0)  # PII: 걸러져야 함
    s.traces.record(s.night, s.act, "그냥 갈까", 900, 3.0)
    out = runner._step(s, "ev_222_n3", {"input_prefill": {"text": "x", "typing": "slow"}})
    (pre,) = _steps_named(out, "input_prefill")
    assert pre.text == "그냥 갈까" and pre.typing == "slow"


def test_open_game_shows_the_prologue_once(content) -> None:
    """가입하면 프롤로그 독백이 나온다. 두 번은 나오지 않는다."""
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    runner = EventRunner(content)
    out = runner.open_game(s)
    assert not steps(out, "screen")  # 가입 화면으로 되돌리지 않는다
    lines = [ln for e in out for ln in getattr(e, "lines", [])]
    assert lines[0] == "삼수."
    assert s.screen == "modem"
    assert any("은하수가 이틀째 안 보인다." in ln for ln in lines)
    assert runner.open_game(s) == []
