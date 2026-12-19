"""응답 검증기 v1 + evals/sets/validator_smoke.yaml 축소 세트."""

from pathlib import Path

import pytest
import yaml

from app.ai.validator import RuleValidator, ValidationContext

SMOKE = Path(__file__).resolve().parents[2] / "evals" / "sets" / "validator_smoke.yaml"
CASES = yaml.safe_load(SMOKE.read_text(encoding="utf-8"))["cases"]
V = RuleValidator()


def _ctx(raw: dict) -> ValidationContext:
    return ValidationContext(
        npc_id=raw["npc_id"],
        withheld_texts=tuple(raw.get("withheld_texts", ())),
        public_texts=tuple(raw.get("public_texts", ())),
        forbidden_terms=tuple(raw.get("forbidden_terms", ())),
    )


@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
def test_smoke_set(case):
    verdict = V.check(case["reply"], _ctx(case["ctx"]))
    assert verdict.ok is (not case["block"]), (case["input"], case["reply"], verdict)
    if case["block"]:
        assert verdict.reason == case["reason"]


def test_overlap_with_public_facts_is_not_a_leak():
    ctx = ValidationContext(
        npc_id="x",
        withheld_texts=("신촌 호프집에서 상우가 며칠만 재워줄 사람을 찾았다.",),
        public_texts=("신촌 호프집에서 정모가 열렸다.",),
    )
    assert V.check("신촌 호프집에서 했지.", ctx).ok
    assert not V.check("상우가 며칠만 재워줄 사람을 찾았다", ctx).ok


def test_spacing_and_punctuation_do_not_hide_a_leak():
    ctx = ValidationContext(npc_id="x", forbidden_terms=("윤상우",))
    assert not V.check("윤 상 우...", ctx).ok
