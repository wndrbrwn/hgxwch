"""돌아보는 버릇 예측 실험 (evals/look_predict.py). 규칙을 맞게 옮겼는지, 재는 법이 맞는지 본다."""

import json
import math
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from evals.look_predict import (  # noqa: E402
    BACK,
    FRONT,
    HABITS,
    Look,
    export,
    find_looks,
    measure,
    play,
    replay,
)


def frames(yaws, z=-5.0, speed=0.0):
    keys = {"x": 0.0, "lit": ["1:3"], "target": None, "held": 0.0, "seen": False}
    return [{"t": i / 10, "z": z - speed * i / 10, "yaw": y, **keys} for i, y in enumerate(yaws)]


def test_the_ported_rules_win_as_often_as_the_original():
    """rules.test.ts를 WATCH_STATS=1로 돌린 값과 같다 (200판: 0%, 42%)."""
    for every, win in ((None, 0.0), (7, 0.42)):
        assert sum(play(i + 1, every)[0].phase == "out" for i in range(200)) / 200 == win


def test_a_glance_counts_but_walking_or_sweeping_past_does_not():
    side = math.pi / 2
    assert [v.side for v in find_looks(frames([side] * 3 + [0.0] * 5 + [side] * 3))] == [FRONT]
    assert [v.side for v in find_looks(frames([side] * 3 + [math.pi] * 5 + [side] * 3))] == [BACK]
    assert find_looks(frames([0.0] * 20, speed=1.7)) == []  # 걸어가는 중
    assert find_looks(frames([side - 0.45 * i for i in range(8)])) == []  # 맞은편 모니터로 돌다 스침


@pytest.mark.parametrize("habit", [h for h in HABITS if "원래" not in h])
def test_found_looks_match_what_the_bot_really_did(habit):
    real = found = 0
    for seed in range(1, 41):
        done: list[int] = []
        _, log = play(seed, 3.5, HABITS[habit], 0.15, done)
        real, found = real + len(done), found + len(find_looks(log))
    assert abs(found - real) <= real * 0.05


def test_no_model_beats_a_coin_when_there_is_no_habit():
    t = measure([play(i + 1, 3.5, HABITS["버릇 없음 (대조군)"])[1]] for i in range(150))
    for name, score in t.side.items():
        assert abs(score.rate - 0.5) < 0.07, name


def test_guesses_use_only_the_past():
    looks = [Look(v, i * 4.0, i * 4 + 0.5, -5.0, ["1:3"], False) for i, v in enumerate([1, -1, -1, 1, -1, 1])]
    rows = replay(looks)
    assert [r[:2] for r in replay(looks[:4])] == [r[:2] for r in rows[:3]]
    looks[-1].side = BACK
    assert replay(looks)[-1][:2] == rows[-1][:2]


def test_exported_weights_are_current():
    saved = json.loads((ROOT / "evals/look_predict.json").read_text(encoding="utf-8"))
    assert saved == json.loads(json.dumps(export()))
    assert "미측정" in saved["note"]
