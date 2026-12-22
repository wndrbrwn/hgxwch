"""버릇 단서 해금: 양쪽을 본 뒤 + 노트/질문 (seen 추적)."""

import pytest

from app.api.models import RuleNoteEntry
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore, tells
from app.game.tells import TellUnlocker


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.fixture
def s(content):
    s = SessionStore(content).create(difficulty="normal")
    s.signup("김철수", "철수★")
    s.connect()
    return s


@pytest.fixture(scope="module")
def unlocker(content):
    return TellUnlocker(content)


def note(s, no, status="real", guess=None):
    s.rule_notes[no] = RuleNoteEntry(rule_no=no, status=status, author_guess=guess)


def test_nothing_seen_nothing_unlocked(s, unlocker):
    note(s, 3, guess="은하수")
    assert unlocker.sync(s) == []


def test_perfect_needs_both_sides_seen_and_right_author(content, s, unlocker):
    tells.see_letter(s, content, "v0")
    note(s, 3, guess="은하수")
    assert unlocker.sync(s) == []  # 게시글을 아직 안 봤다
    tells.see_post(s, "bbs_a1_eunhasu_letter_1222")
    assert unlocker.sync(s) == ["c_tell_perfect"]
    assert unlocker.sync(s) == []  # 두 번 풀리지 않는다


def test_wrong_author_guess_does_not_unlock(content, s, unlocker):
    tells.see_letter(s, content, "v0")
    tells.see_post(s, "bbs_a1_eunhasu_letter_1222")
    note(s, 3, guess="출근중")
    assert unlocker.sync(s) == []


def test_guess_by_handle_of_other_rule_author_fails(content, s, unlocker):
    """r3의 진짜 작성자가 은하수라서, 다른 규칙 노트에 은하수를 적어도 r3 단서는 안 풀린다."""
    tells.see_letter(s, content, "v0")
    tells.see_post(s, "bbs_a1_eunhasu_letter_1222")
    note(s, 2, guess="은하수")
    assert unlocker.sync(s) == []


def test_topic_asked_path(content, s, unlocker):
    tells.see_letter(s, content, "v1")
    tells.see_post(s, "bbs_a1_notice_eunhasu")
    tells.record_topic(s, "sysop", "tell_kome")
    assert unlocker.sync(s) == ["c_tell_kome"]


def test_topic_asked_wrong_npc_fails(content, s, unlocker):
    tells.see_letter(s, content, "v1")
    tells.see_post(s, "bbs_a1_notice_eunhasu")
    tells.record_topic(s, "chulgeun", "tell_kome")
    assert unlocker.sync(s) == []


def test_pisces_needs_both_marked_unknown(content, s, unlocker):
    tells.see_letter(s, content, "v2")
    tells.see_log(s, "log_971221_0115")
    note(s, 4, status="unknown")
    assert unlocker.sync(s) == []
    note(s, 11, status="unknown")
    assert unlocker.sync(s) == ["c_tell_pisces"]


def test_pisces_marked_real_does_not_count(content, s, unlocker):
    tells.see_letter(s, content, "v2")
    tells.see_log(s, "log_971221_0115")
    note(s, 4, status="unknown")
    note(s, 11, status="real")
    assert unlocker.sync(s) == []


def test_letter_version_marks_its_rules_only(content, s):
    tells.see_letter(s, content, "v0")
    assert {"letter:r1", "letter:r3"} <= s.seen and "letter:r4" not in s.seen


def test_decoy_has_no_unlock_condition(content, s, unlocker):
    tells.see_letter(s, content, "v4")
    assert "c_tell_decoy" not in unlocker.sync(s)


def test_unknown_condition_key_never_unlocks(content, unlocker, s):
    assert unlocker._met({"mystery": 1}, s) is False


def test_eunhasu_handle_maps_to_her_not_the_script_entity(unlocker):
    assert unlocker._handle_to_npc["은하수"] == "eunhasu"
    assert "HGXWCH" not in unlocker._handle_to_npc
