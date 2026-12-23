"""새벽세시 자료실 로그."""

import dataclasses

import pytest

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore
from app.game.archive import ARCHIVE_OPEN, list_logs, open_log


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
    assert log.lines == ["[97/12/21 01:15] 물고기자리: 다들 잘 들어갔어? 몇일 동안 못 들어올 듯."]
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
    unwritten = dataclasses.replace(content, logs={})  # 본문 파일이 없고 '화자: 대사' 인용도 없다
    assert open_log(unwritten, s, "log_971220")[0].lines == []


def test_every_archive_file_has_a_body(content, s):
    """열리는 파일은 전부 읽을 것이 있다 (빈 화면이 단서로 풀리지 않게)."""
    s.flags.add(ARCHIVE_OPEN)
    for log_id in list_logs(content, s):
        assert open_log(content, s, log_id)[0].lines, log_id


def test_meetup_night_log_matches_the_lines_that_return_at_222(content):
    body = content.logs["log_971220"]
    assert "[97/12/20 23:41] 물고기자리: 나 며칠만 재워줄 사람?" in body
    assert "[97/12/20 23:42] 0000: 다들 Y2K 대비는 하고 계심? ※" in body


def test_written_log_body_is_served_instead_of_summary(content, s):
    s.flags.add(ARCHIVE_OPEN)
    log, steps = open_log(content, s, "log_991222_v0")
    assert log.lines[0].startswith("[99/12/22 02:22]") and "HGXWCH" in log.lines[0]
    assert not any("캡처" in line or "뿐" in line for line in log.lines)  # summary 설명은 나가지 않는다
    assert [x.clue_id for x in steps] == ["c_v0_capture"]


def test_v0_capture_has_only_rules_one_to_three(content):
    body = "\n".join(content.logs["log_991222_v0"])
    for rule in content.rules.rules:
        assert (rule.text in body) == (rule.no <= 3)


def test_notice_log_ends_with_kome(content):
    assert content.logs["log_971219_notice"][-1].endswith("※")


# --- content 검사: logs/<id>.log ---


@pytest.fixture
def content_copy(tmp_path):
    import shutil

    dst = tmp_path / "content"
    shutil.copytree(default_content_dir(), dst)
    return dst


def _errors(root):
    from app.content.loader import validate_content

    _, report = validate_content(root)
    return {(i.code, i.where) for i in report.issues if i.severity == "error"}


def test_undeclared_log_file_is_an_error(content_copy):
    (content_copy / "logs" / "log_nope.log").write_text("x: y\n", encoding="utf-8")
    assert ("ref_missing", "logs/log_nope.log") in _errors(content_copy)


def test_log_must_keep_summary_quote(content_copy):
    (content_copy / "logs" / "log_991223_0412.log").write_text("[99/12/23 04:12] 아무 말\n", encoding="utf-8")
    assert ("log_summary_mismatch", "logs/log_991223_0412.log") in _errors(content_copy)


def test_log_must_not_hold_real_names(content_copy):
    from app.content import load_content as load

    name = next(v for k, v in load(content_copy).truth.real_names.items() if k == "sysop")
    path = content_copy / "logs" / "log_971219_notice.log"
    path.write_text(path.read_text(encoding="utf-8") + f"{name}\n", encoding="utf-8")
    assert ("log_real_name", "logs/log_971219_notice.log") in _errors(content_copy)


def test_last_log_ends_on_typing_with_nothing_after(content):
    lines = content.logs["log_971221_0222"]
    assert lines[-1].endswith("새벽세시 님이 입력 중…")


# --- 파일 목록 (list_logs), 일상 로그 ---


def test_list_logs_closed_then_sorted_by_date(content, s):
    from app.game.archive import list_logs

    assert list_logs(content, s) is None
    s.flags.add(ARCHIVE_OPEN)
    ids = list_logs(content, s)
    assert "log_filler" not in ids and ids[-1] == "log_991223_0412"
    assert ids.index("log_971118") < ids.index("log_971219_notice") < ids.index("log_f_980114")
    keys = [i.removeprefix("log_f_").removeprefix("log_") for i in ids]
    assert keys == sorted(keys)


def test_filler_log_opens_without_clue(content, s, monkeypatch):
    s.flags.add(ARCHIVE_OPEN)
    monkeypatch.setitem(content.logs, "log_f_980305", ["[98/03/05 23:10] 0000: 접속 3명 ※"])
    log, steps = open_log(content, s, "log_f_980305")
    assert log.lines == ["[98/03/05 23:10] 0000: 접속 3명 ※"] and steps == []
    assert "log:log_f_980305" in s.seen


def test_filler_log_id_shape_is_checked(content_copy):
    (content_copy / "logs" / "filler" / "log_f_bad.log").write_text("x\n", encoding="utf-8")
    assert ("log_filler_id", "logs/filler/log_f_bad.log") in _errors(content_copy)


def test_filler_logs_keep_tells_with_their_owners(content):
    """일상 로그가 버릇 단서를 흐리지 않게: '몇일'은 아무도, ※는 0000만, '필히'는 출근중만."""
    fillers = {k: v for k, v in content.logs.items() if k.startswith("log_f_")}
    assert len(fillers) == 14
    for log_id, lines in fillers.items():
        for line in lines:
            assert "몇일" not in line, log_id
            if "※" in line:
                assert "] 0000:" in line, (log_id, line)
            if "필히" in line:
                assert "] 출근중:" in line, (log_id, line)
            assert "02:22" not in line and "02시 22분" not in line, (log_id, line)


def test_opening_the_same_file_twice_counts_once():
    from app.content import load_content
    from app.content.loader import default_content_dir
    from app.game import SessionStore
    from app.game.archive import ARCHIVE_OPEN, open_log

    content = load_content(default_content_dir())
    s = SessionStore(content).create()
    s.flags.add(ARCHIVE_OPEN)
    first, second = [i for i in content.logs if i.startswith("log_f_")][:2]
    for log_id in (first, first, second):
        open_log(content, s, log_id)
    assert s.counters["logs_opened"] == 2
