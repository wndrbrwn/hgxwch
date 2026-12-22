"""4막 PC방: 고백 장면의 순서와 갈래, 지목 반응."""

from datetime import timedelta

import pytest

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore
from app.game.endings import EndingJudge


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.fixture
def s(content):
    s = SessionStore(content).create()
    s.signup("한지우", "지우개")
    while s.act < 4:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    s.connect()
    s.scene, s.screen = "sc_pcbang", "offline"
    return s


def _until(s, runner, hhmm):
    h, m = (int(x) for x in hhmm.split(":"))
    end = s.clock.night.start.replace(hour=h, minute=m)
    out = []
    while s.clock.now < end:
        s.clock.set_time(min(end, s.clock.now + timedelta(minutes=1)))
        out += runner.poll(s)
    return [e.line for e in out if getattr(e, "step", "") == "chat"]


def test_everyone_speaks_before_the_reveal(content, s):
    lines = _until(s, EventRunner(content), "23:29")
    assert {"confront_started", "confront_done"} <= s.flags
    order = [
        lines.index(t)
        for t in ("1메가 안 됨.", "그니까 저는 아닌 거죠?", "뭐라고 쳤는데.", "다들 그날 얘기를 하네.")
    ]
    assert order == sorted(order)


def test_authorship_only_comes_out_when_the_player_holds_evidence(content, s):
    plain = " ".join(_until(s, EventRunner(content), "23:29"))
    assert "정모가 없었다고 적으면" not in plain and "별은용" not in plain


def test_confession_branches_follow_clues(content, s):
    s.clues |= {"c_tell_kome", "c_react_byeolsatang", "c_london_name", "c_log_plea"}
    said = " ".join(_until(s, EventRunner(content), "23:29"))
    for part in ("정모가 없었다고 적으면", "별은용", "여자친구 없어", "Y2K 대비를 물어봤음"):
        assert part in said
    assert {"britpop_told_lie", "byeol_told_words"} <= s.flags


def test_confession_uses_no_real_names(content, s):
    s.clues |= {"c_tell_kome", "c_react_byeolsatang", "c_london_name", "c_log_plea"}
    said = " ".join(_until(s, EventRunner(content), "23:29"))
    names = [n for n in content.truth.real_names.values() if not n.startswith("{")]
    assert not any(n in said or n[1:] in said for n in names)


def test_accusation_gets_an_answer_from_the_accused(content, s):
    j = EndingJudge(content)

    def accuse(no, who):
        return j.accusation_reaction(s, who, j.accuse(s, no, who))

    assert accuse(5, "0000")[0].line == "증거 있음?"  # 맞아도 근거가 없으면
    s.clues.add("c_tell_kome")
    assert "인정함" in accuse(8, "0000")[0].line
    assert accuse(4, "새벽세시")[0].line.endswith("안 보냈는데요")  # 아무도 쓰지 않은 규칙
    s.clues.add("c_react_chulgeun")
    assert accuse(7, "출근중")[0].step == "screen_insert"  # 빈자리 모니터
    assert accuse(3, "은하수") == []  # 아직 오지 않았다
    assert accuse(11, "none") == []


def test_every_rule_author_can_acknowledge(content):
    lines = content.common.rule_note["accusation_lines"]
    for r in content.rules.rules:
        assert (r.no in lines["acknowledged"]) == (r.author is not None), r.no
