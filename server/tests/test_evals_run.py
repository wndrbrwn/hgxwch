"""평가 실행기(evals.run): 통과 집계, 실패 검출, 결과 저장."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from evals import run as ev  # noqa: E402


def test_smoke_suites_pass():
    for name in ev.GROUPS["smoke"]:
        r = ev.SUITES[name](None)
        assert r.total > 0 and r.rate == 1.0, r.failures


def test_record_collects_failures_and_render_marks_fail():
    r = ev.SuiteResult("x", "m", 1.0)
    r.record("a", True)
    r.record("b", False, "나쁨")
    out = ev.render([r], {"suites": [{"name": "x", "rate": 1.0}]})
    assert "FAIL" in out and "-50.0%p" in out and "x/b: 나쁨" in out


def test_main_saves_result_and_exit_code(tmp_path, monkeypatch):
    monkeypatch.setattr(ev, "RESULTS", tmp_path)
    assert ev.main(["--suite", "rule_scenarios"]) == 0
    (saved,) = tmp_path.glob("*.json")
    assert json.loads(saved.read_text(encoding="utf-8"))["suites"][0]["name"] == "rule_scenarios"


def test_content_warning_when_content_dir_points_elsewhere(tmp_path, monkeypatch):
    monkeypatch.delenv("CONTENT_DIR", raising=False)
    assert ev.content_warning() is None
    monkeypatch.setenv("CONTENT_DIR", str(tmp_path))
    warn = ev.content_warning()
    assert warn and str(tmp_path) in warn


def test_consistency_scoring_ignores_words_from_the_question(monkeypatch):
    def fake(name, limit):
        case = {"id": "c1", "npc": "britpop", "input": "파리 갔었어?", "contradict": ["파리", "뉴욕"]}
        bad = {**case, "id": "c2"}
        return [
            {"case": case, "reply": "파리 말고 런던", "error": "", "fallback": False},
            {"case": bad, "reply": "뉴욕이었지", "error": "", "fallback": True},
        ]

    monkeypatch.setattr(ev, "_llm_calls", fake)
    r = ev.run_consistency(None)
    assert (r.passed, r.total) == (1, 2) and "fallback 50%" in r.metric


def test_consistency_set_targets_voiced_characters():
    content = ev.load_content(ev.default_content_dir())
    cases = ev._load("consistency")["cases"]
    assert len(cases) == 80
    assert all(content.characters[c["npc"]].uses_llm and c["contradict"] for c in cases)
