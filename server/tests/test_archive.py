"""새벽세시 자료실 로그."""

import pytest

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore
from app.game.archive import ARCHIVE_OPEN, open_log


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.fixture
def s(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수★")
    s.connect()
    return s


def test_closed_archive_refuses(content, s):
    assert open_log(content, s, "log_971221_0115") == (None, [])


def test_open_log_gives_clue_quote_and_seen(content, s):
    s.flags.add(ARCHIVE_OPEN)
    log, steps = open_log(content, s, "log_971221_0115")
    assert log.lines == ["물고기자리: 다들 잘 들어갔어? 몇일 동안 못 들어올 듯."]
    assert "c_log_typo" in s.clues and [x.clue_id for x in steps] == ["c_log_typo"]
    assert "log:log_971221_0115" in s.seen
    _, again = open_log(content, s, "log_971221_0115")
    assert again == []  # 단서는 한 번만


def test_filler_and_unknown_are_refused(content, s):
    s.flags.add(ARCHIVE_OPEN)
    assert open_log(content, s, "log_filler")[0] is None
    assert open_log(content, s, "nope")[0] is None


def test_descriptive_summary_is_not_shown(content, s):
    s.flags.add(ARCHIVE_OPEN)
    log, _ = open_log(content, s, "log_991222_v0")
    assert log.lines == []
