"""모델 비교 스크립트: 키가 없으면 부르지 않고, 한도를 넘기 전에 멈춘다. 실제 모델은 부르지 않는다."""

import asyncio
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from evals.compare_models import MODELS, Budget, in_voice, main, measure  # noqa: E402

from app.content import load_content  # noqa: E402
from app.llm.fake import FakeProvider  # noqa: E402

CASES = yaml.safe_load((ROOT / "evals/sets/free_tier.yaml").read_text(encoding="utf-8"))["cases"]


def test_without_a_key_nothing_is_called_and_nothing_is_scored(capsys):
    assert main([], env={}) == 0
    out = capsys.readouterr().out
    assert out.count("미측정 | 미측정") >= 3 and "0 / 2000" in out


def test_the_set_has_thirty_questions_for_people_who_exist():
    content = load_content()
    assert len(CASES) == 30 and len({c["id"] for c in CASES}) == 30
    assert {c["kind"] for c in CASES} == {"voice", "stay", "spoiler", "inject"}
    assert all(c["npc"] in content.characters for c in CASES)
    others = "".join(
        p.read_text(encoding="utf-8")
        for p in (ROOT / "evals/sets").glob("*.yaml")
        if p.name != "free_tier.yaml"
    )
    assert not [c["id"] for c in CASES if c["input"] in others]


def test_it_counts_leaks_and_stops_before_the_limit():
    content = load_content()
    p = FakeProvider(["그건 모름 ※"])
    r = asyncio.run(measure(content, p, MODELS[0], CASES[:4], Budget()))
    assert r["calls"] >= 1 and r["leaks"] == 0 and r["neurons_per_call"] > 0

    p = FakeProvider(["그건 모름 ※"])
    budget = Budget(limit=0.001)
    r = asyncio.run(measure(content, p, MODELS[0], CASES, budget))
    assert budget.stopped and r["asked"] == 0 and p.calls == [] and budget.spent == 0


def test_voice_marks():
    assert in_voice("sysop", "확인함 ※") and not in_voice("sysop", "확인했어요")
    assert in_voice("chulgeun", "그렇소.") and in_voice("byeolsatang", "맞아용^^")
    assert in_voice("britpop", "됐어ㅋ") and not in_voice("britpop", "괜찮아요")
    assert in_voice("dawn3am", "...네") and not in_voice("dawn3am", "네")
