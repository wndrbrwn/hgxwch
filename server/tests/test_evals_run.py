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
