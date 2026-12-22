"""규칙 엔진 v1 + evals/sets/rule_scenarios.yaml (1막분 r1~r4)."""

from pathlib import Path

import pytest
import yaml

from app.content import load_content
from app.content.loader import default_content_dir
from app.game.rules import (
    GreetingTimeout,
    LetterEdit,
    LetterSent,
    PhantomChanged,
    PlayerMessage,
    RuleEngine,
    RuleState,
    StarChanged,
    StarTimeout,
    UserJoined,
    UserLeft,
    name_forms,
)

SET = Path(__file__).resolve().parents[2] / "evals" / "sets" / "rule_scenarios.yaml"
CASES = yaml.safe_load(SET.read_text(encoding="utf-8"))["cases"]


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.fixture(scope="module")
def engine(content):
    return RuleEngine(content)


def _obs(step: dict):
    match step["do"]:
        case "say":
            return PlayerMessage(step["channel"], step["text"], step.get("to"))
        case "join":
            return UserJoined(step["handle"], step["at"], step.get("in_room", True))
        case "leave":
            return UserLeft(step["handle"])
        case "greet_timeout":
            return GreetingTimeout(step["handle"])
        case "star":
            return StarChanged(step.get("handle"), step.get("starred", True))
        case "star_timeout":
            return StarTimeout()
        case "phantom":
            return PhantomChanged(step["active"])
        case "send":
            return LetterSent(step["total"])
        case "delete_letter" | "delete_line" as kind:
            return LetterEdit(kind)
    raise AssertionError(step)


@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
def test_rule_scenarios(engine, case):
    state = RuleState()
    night = case["night"]
    for step in case["steps"]:
        if step["do"] == "new_night":
            night = step["night"]
            state.start_night()
            continue
        got = engine.observe(
            state, _obs(step), letters=case["letters"], real_name=case["real_name"], night=night
        )
        assert [v.rule_id for v in got] == step.get("expect", []), step
        if "react" in step:
            assert sorted(engine.reaction_events(got)) == sorted(step["react"]), step
        for v in got:
            if "consequences" in step:
                assert list(v.consequences) == step["consequences"], step
            if "night_index" in step:
                assert v.night_index == step["night_index"], step


def test_check_does_not_change_state(engine):
    state = RuleState()
    hit = engine.check(state, LetterEdit("delete_letter"), letters=["v1"], real_name="김철수")
    assert hit == ["r2"] and not state.violations


def test_r1_is_not_counted_and_has_no_penalty(engine):
    state = RuleState()
    (v,) = engine.observe(state, LetterSent(8), letters=["v1"], real_name=None, night="n1")
    assert not v.counted and v.consequences == () and state.counted_total == 0


def test_penalty_two_corrupts_letter_and_lowers_author_trust(engine):
    state = RuleState()
    kw = {"letters": ["v1"], "real_name": "김철수", "night": "n1"}
    engine.observe(state, UserJoined("은하수", "02:22"), **kw)
    engine.observe(state, PlayerMessage("room", "안녕"), **kw)
    (v,) = engine.observe(state, PlayerMessage("room", "누구야"), **kw)
    assert state.letter_corruption == 1
    assert v.trust_delta == {"eunhasu": -10}
    (v3,) = engine.observe(state, PlayerMessage("room", "야"), **kw)
    assert v3.consequences == ("disconnect",) and state.forced_disconnect


def test_bad_ending_threshold_by_mode(engine):
    state = RuleState()
    for i in range(6):
        engine.observe(state, LetterEdit("delete_line"), letters=["v1"], real_name=None, night=f"n{i}")
    assert engine.bad_ending(state, "normal")
    assert engine.bad_ending(state, "nightmare")
    assert not engine.bad_ending(state, "story")


def test_warn_mode_flag(engine):
    assert engine.warn_before_violation("story") and not engine.warn_before_violation("normal")


def test_reaction_events_exist_in_common(content):
    ids = {e.id for e in content.common.reaction_events}
    for r in content.rules.rules:
        if r.reaction:
            assert r.reaction.event in ids, r.id


def test_name_forms():
    assert name_forms("김철수") == ("김철수", "철수")
    assert name_forms("남궁 민수") == ("남궁민수", "민수")
    assert name_forms("이강") == ("이강",)


@pytest.mark.parametrize("text", ["김.철.수예요", "철-수", "김\u200b철수", "ｋｉｍ"])
def test_r4_sees_through_symbols_and_full_width(engine, text):
    real = "kim" if text == "ｋｉｍ" else "김철수"
    hit = engine.check(RuleState(), PlayerMessage("room", text), letters=["v1"], real_name=real)
    assert "r4" in hit


def test_r4_not_hit_by_unrelated_text(engine):
    hit = engine.check(RuleState(), PlayerMessage("room", "철이 수상해"), letters=["v1"], real_name="김철수")
    assert "r4" not in hit


@pytest.mark.parametrize(
    ("real", "text"),
    [
        ("한지우", "97년 로그 지우셨죠"),
        ("한지우", "저 지우개예요"),
        ("한지우", "편지 지우는 거 어떻게 해요"),
        ("김하나", "하나도 안 무서운데요"),
        ("이수정", "글 수정이 안 돼요"),
        ("박재수", "저 재수생이에요"),
        ("이강", "우리집 이강아지 봤어요?"),
        ("김철수", "이제 철수합시다"),
        ("kim", "kimchi"),
        ("Tim", "what time"),
    ],
)
def test_r4_ignores_words_that_only_look_like_the_name(engine, real, text):
    assert "r4" not in engine.check(RuleState(), PlayerMessage("room", text), letters=["v1"], real_name=real)


@pytest.mark.parametrize(
    ("real", "text"),
    [
        ("한지우", "지우예요"),
        ("한지우", "저는 지우라고 해요"),
        ("한지우", "제 이름은 지우"),
        ("한지우", "저는 한지우개라고 합니다"),  # 전체 이름은 어디에 있든 센다
        ("김하나", "하나"),
        ("김철수", "저는철수라고해요"),
        ("김철수", "철수도 왔어요"),
        ("남궁민수", "민수야 하고 부르던데"),
        ("이강", "저 이강이에요"),
        ("kim", "my name is kim"),
    ],
)
def test_r4_hears_the_name(engine, real, text):
    assert "r4" in engine.check(RuleState(), PlayerMessage("room", text), letters=["v1"], real_name=real)


def test_one_action_raises_penalty_once(engine):
    state = RuleState()
    kw = {"letters": ["v1"], "real_name": "김철수", "night": "n1"}
    engine.observe(state, UserJoined("은하수", "02:30"), **kw)
    got = engine.observe(state, PlayerMessage("room", "김철수입니다"), **kw)
    assert [v.rule_id for v in got] == ["r3", "r4"]
    assert {v.night_index for v in got} == {1} and state.night_counts["n1"] == 1
    assert state.counted_total == 2
    assert engine.reaction_events(got) == ["ev_react_entity"]
