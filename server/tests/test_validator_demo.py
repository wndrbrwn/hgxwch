"""검증기 시연(evals/validator_demo.py)이 모델 없이 돌고, 게임의 본명이나 대화명을 보여 주지 않는지 본다."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from evals.validator_demo import main  # noqa: E402

from app.content import load_content  # noqa: E402
from app.content.loader import default_content_dir  # noqa: E402


def test_demo_runs_and_shows_nothing_from_the_story(capsys):
    assert main() == 0
    out = capsys.readouterr().out
    assert "지어낸" in out and "못 잡는다" in out
    content = load_content(default_content_dir())
    names = [n for n in content.truth.real_names.values() if not n.startswith("{")]
    names += [c.handle for c in content.characters.values()]
    assert [n for n in names if n in out] == []
