"""엔딩 판정 5종과 4막 지목."""

import pytest
from fastapi.testclient import TestClient

from app.api.models import RuleNoteEntry
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import GameError, SessionStore
from app.game.endings import EndingJudge
from app.game.rules import Violation
from app.main import create_app

AUTHORS = {3: "은하수", 5: "0000", 6: "새벽세시", 7: "출근중", 8: "0000", 9: "별사탕"}
NO_AUTHOR = (4, 10, 11, 12)


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.fixture(scope="module")
def judge(content):
    return EndingJudge(content)


def _to_act4(s):
    while s.act < 4:
        s.clock.now = s.clock.night.end
        s.clock.next_night()
    s.events_done.add("ev_midnight")


@pytest.fixture
def s(content):
    s = SessionStore(content).create(difficulty="normal")
    s.signup("김철수", "철수★")
    s.connect()
    _to_act4(s)
    return s


def perfect_notes(s):
    for no, h in AUTHORS.items():
        s.rule_notes[no] = RuleNoteEntry(rule_no=no, status="real", author_guess=h)
    for no in NO_AUTHOR:
        s.rule_notes[no] = RuleNoteEntry(rule_no=no, status="unknown", author_guess="none")


def test_only_send_and_keep_visible_at_first(judge, s):
    assert judge.visible_choices(s) == ["mc_send", "mc_keep"]


def test_hidden_choice_rejected(judge, s):
    with pytest.raises(GameError) as e:
        judge.choose(s, "mc_page", reply_text="여보세요")
    assert e.value.code == "choice_hidden"
    with pytest.raises(GameError):
        judge.choose(s, "mc_tell")
    assert s.ending is None


def test_not_before_midnight(judge, s):
    s.events_done.discard("ev_midnight")
    with pytest.raises(GameError) as e:
        judge.choose(s, "mc_keep")
    assert e.value.code == "not_midnight"


def test_ending_a_needs_seven(judge, s):
    with pytest.raises(GameError) as e:
        judge.choose(s, "mc_send", ["a", "b"])
    assert e.value.code == "recipients_mismatch"
    assert judge.choose(s, "mc_send", list("abcdefg")) == "A"
    assert s.letters_sent == 7


def test_same_recipient_in_other_spelling_counts_once(judge, s):
    with pytest.raises(GameError) as e:
        judge.choose(s, "mc_send", ["ab", "ＡＢ", "a b", "c", "d", "e", "f"])
    assert e.value.code == "recipients_mismatch"


def test_ending_b_keep(judge, s):
    assert judge.choose(s, "mc_keep") == "B"


def test_ending_c_requires_confessed_all(judge, s):
    s.flags.add("player_confessed")
    s.flags.add("confessed_all")
    assert judge.choose(s, "mc_tell") == "C"


def test_partial_confession_falls_to_b_with_marker(judge, s):
    s.flags.add("player_confessed")
    assert judge.choose(s, "mc_tell") == "B"
    assert "eunhasu_said_only_ok" in s.flags
    # 엔딩 장면 앞에 은하수의 '응.'과 떠나는 장면이 붙는다. 다른 B 엔딩에는 없다
    steps = judge.scene("B", s)
    assert steps[0].step == "chat" and steps[0].line == "응."
    assert steps[1].step == "narration"
    s.flags.discard("eunhasu_said_only_ok")
    assert all(x.step != "chat" for x in judge.scene("B", s))


def test_ending_d_needs_both_conditions(judge, s):
    s.clues.add("c_pager_number")
    assert "mc_page" not in judge.visible_choices(s)  # 노트가 완벽하지 않다
    perfect_notes(s)
    s.clues.discard("c_pager_number")
    assert "mc_page" not in judge.visible_choices(s)  # 번호를 못 봤다
    s.clues.add("c_pager_number")
    assert "mc_page" in judge.visible_choices(s)
    assert judge.choose(s, "mc_page", reply_text="나 왔어. 늦어서 미안해") == "D"
    assert s.ending_record["d_reply"] == "나 왔어. 늦어서 미안해"


def test_d_reply_blocked_by_pii_becomes_ellipsis(judge, s):
    perfect_notes(s)
    s.clues.add("c_pager_number")
    assert judge.choose(s, "mc_page", reply_text="내 번호 010-1234-5678") == "D"
    assert s.ending_record["d_reply"] == "…"


def test_d_reply_empty_becomes_ellipsis(judge, s):
    perfect_notes(s)
    s.clues.add("c_pager_number")
    judge.choose(s, "mc_page", reply_text=None)
    assert s.ending_record["d_reply"] == "…"


def test_one_wrong_guess_breaks_perfect(judge, s):
    perfect_notes(s)
    s.rule_notes[7] = RuleNoteEntry(rule_no=7, author_guess="별사탕")
    assert not judge.rule_note_perfect(s)


def test_marking_authored_rule_as_none_breaks_perfect(judge, s):
    perfect_notes(s)
    s.rule_notes[3] = RuleNoteEntry(rule_no=3, author_guess="none")
    assert not judge.rule_note_perfect(s)


def test_bad_beats_everything(judge, s):
    perfect_notes(s)
    s.clues.add("c_pager_number")
    s.flags.update({"player_confessed", "confessed_all"})
    s.rule_state.violations.extend(Violation("r3", "n", True, 1, (), ()) for _ in range(6))
    assert judge.choose(s, "mc_page", reply_text="안녕") == "bad"
    assert "d_reply" not in s.ending_record


def test_bad_can_trigger_anytime(judge, s):
    s.rule_state.violations.extend(Violation("r3", "n", True, 1, (), ()) for _ in range(6))
    assert judge.check_bad(s) == "bad" and s.ending == "bad"


def test_no_second_ending(judge, s):
    judge.choose(s, "mc_keep")
    with pytest.raises(GameError) as e:
        judge.choose(s, "mc_send", recipients=["a"])
    assert e.value.code == "game_over" and s.ending == "B"


def test_bad_ending_without_a_choice_cannot_be_chosen_over(judge, s):
    s.rule_state.violations.extend(Violation("r3", "n", True, 1, (), ()) for _ in range(6))
    judge.check_bad(s)
    with pytest.raises(GameError) as e:
        judge.choose(s, "mc_keep")
    assert e.value.code == "game_over"


def test_sending_twice_does_not_count_the_letters_twice(judge, s):
    s.letters_sent = 5
    assert judge.choose(s, "mc_send", recipients=["a", "b"]) == "A"
    assert judge.choose(s, "mc_send", recipients=["a", "b"]) == "A"
    assert s.letters_sent == 7


# ---------------------------------------------------------------- 지목


def test_accuse_with_evidence_acknowledged(judge, s):
    s.clues.add("c_tell_oldword")
    r = judge.accuse(s, 7, "출근중")
    assert r.verdict == "acknowledged" and r.npc == "chulgeun"


def test_accuse_by_reaction_clue_also_counts(judge, s):
    s.clues.add("c_react_byeolsatang")
    assert judge.accuse(s, 9, "별사탕").verdict == "acknowledged"


def test_rule5_trace_counts(judge, s):
    s.clues.add("c_rule5_trace")
    assert judge.accuse(s, 5, "0000").verdict == "acknowledged"


def test_accuse_right_without_evidence_denied_and_spent(judge, s):
    assert judge.accuse(s, 7, "출근중").verdict == "denied"
    s.clues.add("c_tell_oldword")
    with pytest.raises(GameError) as e:
        judge.accuse(s, 7, "출근중")
    assert e.value.code == "already_accused"


def test_accuse_wrong_person_denied_even_with_evidence(judge, s):
    s.clues.add("c_tell_oldword")
    assert judge.accuse(s, 7, "별사탕").verdict == "denied"


def test_accuse_cannot_guess_by_brute_force(judge, s):
    s.clues.update({"c_tell_oldword", "c_tell_spelling"})
    handles = ["출근중", "별사탕", "새벽세시", "0000", "은하수"]
    hits = [h for h in handles if _try(judge, s, 7, h) == "acknowledged"]
    assert hits == ["출근중"] or hits == []  # 첫 시도만 유효, 이후는 already_accused
    assert s.rule_notes[7].accused


def _try(judge, s, no, h):
    try:
        return judge.accuse(s, no, h).verdict
    except GameError:
        return "spent"


def test_accuse_nobody_rule_confuses(judge, s):
    s.clues.update({"c_tell_pisces", "c_react_phantom"})
    r = judge.accuse(s, 11, "새벽세시")
    assert r.verdict == "confused" and r.npc is None


def test_decoy_clue_is_not_evidence(judge, s):
    s.clues.add("c_tell_decoy")
    assert judge.accuse(s, 2, "별사탕").verdict != "acknowledged"


def test_accuse_only_in_act4(judge, content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수★")
    s.connect()
    with pytest.raises(GameError) as e:
        judge.accuse(s, 7, "출근중")
    assert e.value.code == "not_act4"


# ---------------------------------------------------------------- HTTP


def test_choices_endpoint_and_accuse_action(content):
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content)
    c = TestClient(app)
    body = c.post("/api/sessions", json={}).json()
    h = {"X-Session-Token": body["token"]}
    base = f"/api/sessions/{body['session_id']}"
    s = app.state.sessions.get(body["session_id"], body["token"])
    s.signup("김철수", "철수★")
    s.connect()
    _to_act4(s)
    s.clues.add("c_tell_oldword")
    ok = c.post(
        f"{base}/actions", headers=h, json={"type": "accuse", "rule_no": 7, "accused_handle": "출근중"}
    )
    assert ok.json()["accepted"] is True
    again = c.post(
        f"{base}/actions", headers=h, json={"type": "accuse", "rule_no": 7, "accused_handle": "출근중"}
    )
    assert again.status_code == 409
    hidden = c.post(f"{base}/choices", headers=h, json={"choice": "mc_page"})
    assert hidden.status_code == 409
    res = c.post(f"{base}/choices", headers=h, json={"choice": "mc_keep"})
    assert res.json()["ending"] == "B" and res.json()["state"]["ending"] == "B"
    # 답이 오다가 끊겨 같은 것을 다시 고르면 장면과 공지를 그대로 다시 받는다
    retry = c.post(f"{base}/choices", headers=h, json={"choice": "mc_keep"})
    assert retry.status_code == 200
    for key in ("ending", "scene", "epilogue"):
        assert retry.json()[key] == res.json()[key]
    assert c.post(f"{base}/choices", headers=h, json={"choice": "mc_send"}).status_code == 409


@pytest.mark.parametrize("ending", ["A", "B", "C", "D", "bad"])
def test_epilogue_is_notice_then_verbatim_2007_line(content, judge, ending):
    steps = judge.epilogue(ending)
    assert [x.step for x in steps] == ["system_msg", "monologue"]
    assert steps[0].text == "그동안 누리넷을 이용해 주셔서 감사합니다."
    expected = next(e.epilogue_2007 for e in content.acts["act4"].endings.items if e.id == ending)
    assert steps[1].lines == [expected]


def test_choices_response_carries_epilogue(content):
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content)
    c = TestClient(app)
    body = c.post("/api/sessions", json={}).json()
    h = {"X-Session-Token": body["token"]}
    s = app.state.sessions.get(body["session_id"], body["token"])
    s.signup("김철수", "철수★")
    s.connect()
    _to_act4(s)
    res = c.post(f"/api/sessions/{body['session_id']}/choices", headers=h, json={"choice": "mc_keep"}).json()
    assert [x["step"] for x in res["epilogue"]] == ["system_msg", "monologue"]


# ---------------------------------------------------------------- 규칙 노트 저장


def test_note_edit_keeps_server_accused_flag(judge, s):
    """지목 뒤 노트를 고쳐도(클라이언트 accused=false) 지목 1회 기록이 풀리지 않는다."""
    judge.accuse(s, 7, "별사탕")
    assert judge.write_note(s, RuleNoteEntry(rule_no=7, memo="다시 보기", accused=False))
    assert s.rule_notes[7].accused and s.rule_notes[7].memo == "다시 보기"
    with pytest.raises(GameError):
        judge.accuse(s, 7, "출근중")


def test_note_cannot_mark_accused_itself(judge, s):
    assert judge.write_note(s, RuleNoteEntry(rule_no=7, accused=True))
    assert not s.rule_notes[7].accused


def test_note_rejects_unknown_rule_and_long_text(judge, s):
    assert not judge.write_note(s, RuleNoteEntry(rule_no=999))
    assert not judge.write_note(s, RuleNoteEntry(rule_no=7, memo="가" * 201))
    assert not judge.write_note(s, RuleNoteEntry(rule_no=7, author_guess="가" * 13))
    assert 999 not in s.rule_notes and 7 not in s.rule_notes


def test_rule_note_action_cannot_reset_accuse(content):
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content)
    c = TestClient(app)
    body = c.post("/api/sessions", json={}).json()
    h = {"X-Session-Token": body["token"]}
    base = f"/api/sessions/{body['session_id']}"
    s = app.state.sessions.get(body["session_id"], body["token"])
    s.signup("김철수", "철수★")
    s.connect()
    _to_act4(s)
    accuse = {"type": "accuse", "rule_no": 7, "accused_handle": "별사탕"}
    assert c.post(f"{base}/actions", headers=h, json=accuse).status_code == 200
    note = {"type": "rule_note", "entry": {"rule_no": 7, "memo": "틀렸나", "accused": False}}
    assert c.post(f"{base}/actions", headers=h, json=note).json()["accepted"] is True
    assert c.post(f"{base}/actions", headers=h, json=accuse).status_code == 409
    bad = {"type": "rule_note", "entry": {"rule_no": 12345}}
    assert c.post(f"{base}/actions", headers=h, json=bad).json()["accepted"] is False


def test_note_and_accuse_accept_loose_handle_spelling(judge, s):
    assert judge.write_note(s, RuleNoteEntry(rule_no=5, author_guess="００００"))
    assert s.rule_notes[5].author_guess == "0000"
    assert judge.write_note(s, RuleNoteEntry(rule_no=7, author_guess=" 출근중 "))
    assert s.rule_notes[7].author_guess == "출근중"
    assert judge.write_note(s, RuleNoteEntry(rule_no=4, author_guess="NONE"))
    assert s.rule_notes[4].author_guess == "none"
    s.clues.add("c_tell_oldword")
    s.rule_notes.pop(7)
    assert judge.accuse(s, 7, "출근중 ").verdict == "acknowledged"


@pytest.mark.parametrize("ending", ["A", "B", "C", "D"])
def test_every_ending_has_a_scene_with_filled_placeholders(judge, s, ending):
    s.ending_record["d_reply"] = "나 왔어. 늦어서 미안해"
    steps = judge.scene(ending, s)
    assert len(steps) >= 6
    text = " ".join(str(getattr(x, "text", "") or getattr(x, "line", "")) for x in steps)
    assert "{" not in text
    if ending == "D":
        assert f"[97/12/21 02:24] {s.handle}: 나 왔어. 늦어서 미안해" in text
    if ending == "C":
        assert s.real_name in text


def test_reply_text_cannot_inject_another_placeholder(judge, s):
    s.ending_record["d_reply"] = "{player_real_name}"
    text = " ".join(getattr(x, "text", "") for x in judge.scene("D", s) if x.step == "text_insert")
    assert s.real_name not in text
