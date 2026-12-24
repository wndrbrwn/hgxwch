"""돌아보는 버릇 예측 실험 (시험판 '문 닫을 시간').

한 판의 기록 {t, x, z, yaw, lit, target, held, seen}만 보고, 플레이어가 다음에 통로 앞/뒤 중
어느 쪽을 돌아볼지와 WINDOW초 안에 돌아볼지를 맞힌다. 판이 시작될 때 가중치는 0이고,
맞힌 뒤에야 답을 보고 배운다 (미리 보고 배우지 않는다).

    python -m evals.look_predict                      # 자동 플레이로 비교
    python -m evals.look_predict --logs 사람기록.jsonl  # 한 줄에 한 판(기록 배열)

자동 플레이로 잰 수치는 사람 정확도가 아니다. 사람 정확도는 기록이 들어올 때까지 미측정이다.
규칙은 client/src/watch/rules.ts(a8226d2)를 옮긴 것이다. 그쪽 숫자가 바뀌면 여기도 맞춘다.
"""

from __future__ import annotations

import argparse
import json
import math
import random
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

Frame = dict[str, Any]
FRONT, BACK = 1, -1  # 앞: yaw 0 (z가 줄어드는 쪽, 뒷문 쪽). 뒤: yaw π

# ---------------------------------------------------------------- 돌아본 순간 찾기

ZONE = 0.6  # 통로 방향에서 이 각도 안이면 그쪽을 본다 (라디안)
STILL = 0.3  # 이보다 느리면 서 있는 것이다 (m/s). 걸어가느라 앞을 보는 것은 돌아본 것으로 치지 않는다
DWELL = 0.25  # 이만큼은 이어서 봐야 한다 (초)
REST = 1.0  # 그동안 고개가 이보다 느려진 때가 있어야 한다 (라디안/초). 옆으로 돌다 스친 것은 뺀다
WINDOW = 3.0


@dataclass
class Look:
    side: int
    start: float
    end: float
    z: float
    lit: list[str]
    saw: bool
    rested: bool = False


def wrap(a: float) -> float:
    return math.atan2(math.sin(a), math.cos(a))


def facing(yaw: float) -> int:
    if abs(wrap(yaw)) < ZONE:
        return FRONT
    return BACK if abs(wrap(yaw - math.pi)) < ZONE else 0


def find_looks(frames: list[Frame]) -> list[Look]:
    """서서 한쪽을 DWELL초 넘게 본 구간들. 기록이 끝날 때까지 이어진 것은 끝을 모르니 마지막 시각으로 둔다."""
    looks: list[Look] = []
    cur: Look | None = None
    for a, b in zip(frames, frames[1:], strict=False):
        dt = b["t"] - a["t"]
        if dt <= 0:
            continue
        still = math.hypot(b["x"] - a["x"], b["z"] - a["z"]) / dt < STILL
        side = facing(b["yaw"]) if still else 0
        if cur and side != cur.side:
            if cur.rested and cur.end - cur.start >= DWELL:
                looks.append(cur)
            cur = None
        if side and cur is None:
            cur = Look(side, a["t"], b["t"], b["z"], list(b["lit"]), False)  # 바뀐 때는 두 기록 사이다
        if cur:
            cur.end, cur.z, cur.lit = b["t"], b["z"], list(b["lit"])
            cur.saw = cur.saw or bool(b["seen"])
            cur.rested = cur.rested or abs(wrap(b["yaw"] - a["yaw"])) / dt < REST
    if cur and cur.rested and cur.end - cur.start >= DWELL:
        looks.append(cur)
    return looks


# ---------------------------------------------------------------- 모델

SIDE_FEATURES = ["bias", "last", "before_last", "nearest_lit", "place", "saw_there"]
SOON_FEATURES = ["bias", "last_gap", "usual_gap", "saw_it", "last"]
RATE = 0.5
DECAY = 0.002


def features(looks: list[Look]) -> tuple[list[float], list[float]]:
    """방금 끝난 돌아보기까지만 보고 만든 입력. 앞은 +1, 뒤는 -1."""
    now = looks[-1]
    rows = [-float(k.split(":")[1]) for k in now.lit]
    near = min(rows, key=lambda z: abs(z - now.z), default=-16.0)
    lit = 0.0 if abs(near - now.z) < 0.5 else (1.0 if near < now.z else -1.0)
    before = float(looks[-2].side) if len(looks) > 1 else 0.0
    gaps = [math.log(max(0.1, b.start - a.end) / WINDOW) for a, b in zip(looks, looks[1:], strict=False)]
    usual = 0.0
    for i, g in enumerate(gaps):
        usual = g if i == 0 else 0.7 * usual + 0.3 * g
    last_gap = gaps[-1] if gaps else 0.0
    side = [1.0, float(now.side), before, lit, (now.z + 7.6) / 8.8, float(now.side) if now.saw else 0.0]
    return side, [1.0, last_gap, usual, 1.0 if now.saw else 0.0, float(now.side)]


@dataclass
class Logistic:
    """p = 1/(1+e^-(w·x)). 배우기: w += RATE·(정답 - p)·x - RATE·DECAY·w"""

    w: list[float]

    def p(self, x: list[float]) -> float:
        z = sum(a * b for a, b in zip(self.w, x, strict=True))
        return 1 / (1 + math.exp(-max(-30.0, min(30.0, z))))

    def learn(self, x: list[float], y: int) -> None:
        err = y - self.p(x)
        self.w = [w + RATE * err * v - RATE * DECAY * w for w, v in zip(self.w, x, strict=True)]


@dataclass
class Score:
    """맞힌 수. 반반이면 0.5로 센다."""

    hit: float = 0.0
    n: int = 0

    def add(self, p: float, y: int) -> None:
        self.hit += 0.5 if p == 0.5 else float((p > 0.5) == bool(y))
        self.n += 1

    @property
    def rate(self) -> float:
        return self.hit / self.n if self.n else float("nan")


SIDE_MODELS = ["무작위", "늘 뒤", "직전과 같은 쪽", "직전과 반대쪽", "많이 본 쪽", "로지스틱", "섞기"]
SOON_MODELS = ["무작위", "늘 안", "늘 밖", "많은 쪽", "평소 간격", "로지스틱"]


GUESSES = ["앞", "뒤", "직전과 같은 쪽", "직전과 반대쪽", "다음 할 일 쪽"]
PENALTY = 0.5


@dataclass
class Mix:
    """짐작 다섯 개를 섞는다. 틀린 짐작의 무게를 PENALTY배로 줄인다. 할 일이 옆이면 그 짐작은 반반."""

    w: list[float] = field(default_factory=lambda: [1.0] * len(GUESSES))

    @staticmethod
    def votes(x: list[float]) -> list[float]:
        return [1.0, 0.0, (1 + x[1]) / 2, (1 - x[1]) / 2, (1 + x[3]) / 2]

    def p(self, x: list[float]) -> float:
        return sum(w * v for w, v in zip(self.w, self.votes(x), strict=True)) / sum(self.w)

    def learn(self, x: list[float], y: int) -> None:
        w = [a * PENALTY ** abs(y - v) for a, v in zip(self.w, self.votes(x), strict=True)]
        self.w = [max(0.02, a / max(w)) for a in w]  # 버릇이 바뀌면 되살아날 만큼은 남긴다


@dataclass
class Learner:
    """한 사람에 대해 배운 것. 판이 바뀌어도 이어 쓸 수 있다."""

    side: Logistic = field(default_factory=lambda: Logistic([0.0] * len(SIDE_FEATURES)))
    soon: Logistic = field(default_factory=lambda: Logistic([0.0] * len(SOON_FEATURES)))
    mix: Mix = field(default_factory=Mix)
    fronts: int = 0
    backs: int = 0
    yes: int = 0
    asked: int = 0


Guess = dict[str, float]


def replay(looks: list[Look], who: Learner | None = None) -> list[tuple[Guess, Guess, int, int]]:
    """한 판을 처음부터 돌리며 맞히고 나서 배운다. (앞을 볼 확률들, WINDOW초 안일 확률들, 두 정답)."""
    who = who or Learner()
    out = []
    for i in range(1, len(looks)):
        last = looks[i - 1].side
        who.fronts += last == FRONT
        who.backs += last == BACK
        xs, xt = features(looks[:i])
        side = {
            "무작위": 0.5,
            "늘 뒤": 0.0,
            "직전과 같은 쪽": float(last == FRONT),
            "직전과 반대쪽": float(last == BACK),
            "많이 본 쪽": who.fronts / (who.fronts + who.backs),
            "로지스틱": who.side.p(xs),
            "섞기": who.mix.p(xs),
        }
        soon = {
            "무작위": 0.5,
            "늘 안": 1.0,
            "늘 밖": 0.0,
            "많은 쪽": (who.yes + 1) / (who.asked + 2),
            "평소 간격": 0.5 if i == 1 else float(xt[2] <= 0),
            "로지스틱": who.soon.p(xt),
        }
        y, q = int(looks[i].side == FRONT), int(looks[i].start - looks[i - 1].end <= WINDOW)
        out.append((side, soon, y, q))
        who.side.learn(xs, y)
        who.mix.learn(xs, y)
        who.soon.learn(xt, q)
        who.yes += q
        who.asked += 1
    return out


@dataclass
class Table:
    side: dict[str, Score] = field(default_factory=lambda: {m: Score() for m in SIDE_MODELS})
    soon: dict[str, Score] = field(default_factory=lambda: {m: Score() for m in SOON_MODELS})
    games: int = 0


def measure(people: Iterable[list[list[Frame]]], only_last: bool = False) -> Table:
    """사람마다 새로 배우고, 그 사람의 판끼리는 이어 배운다. only_last면 마지막 판만 센다."""
    t = Table()
    for games in people:
        who = Learner()
        for k, frames in enumerate(games):
            rows = replay(find_looks(frames), who)
            if only_last and k < len(games) - 1:
                continue
            t.games += 1
            for side, soon, y, q in rows:
                for m, p in side.items():
                    t.side[m].add(p, y)
                for m, p in soon.items():
                    t.soon[m].add(p, q)
    return t


# ---------------------------------------------------------------- 규칙 (rules.ts를 옮긴 것)

DT = 1 / 30
MONITORS, WALK, HOLD = 7, 1.7, 1.5
IT_SPEED, IT_SPEED_PER_OFF, STARE, DIM = 0.62, 0.13, 3.5, 1.4
GONE, FAR, CATCH_AT, SCREEN_X, EYE = (1.5, 4.5), (5.0, 8.0), 0.75, 1.8, 1.52
SEATS = [f"{s}:{r}" for r in (3, 5, 7, 9, 11, 13, 15) for s in (-1, 1)]
X0, X1, Z0, Z1, BODY, EXIT_Z = -0.85, 0.85, -16.45, 1.2, 0.18, -15.9
HALF_X, HALF_Y = 0.77, 0.5


def rng(seed: int) -> Callable[[], float]:
    """engine.ts의 rng와 같은 수열."""
    s = seed & 0xFFFFFFFF

    def draw() -> float:
        nonlocal s
        s = (s + 0x6D2B79F5) & 0xFFFFFFFF
        t = ((s ^ (s >> 15)) * (s | 1)) & 0xFFFFFFFF
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return (t ^ (t >> 14)) / 4294967296

    return draw


def bearing(dx: float, dz: float) -> float:
    return math.atan2(-dx, -dz)


@dataclass
class Watch:
    lit: list[str]
    x: float = 0.0
    z: float = 0.7
    yaw: float = 0.0
    time: float = 0.0
    phase: str = "play"
    target: str | None = None
    held: float = 0.0
    it: tuple[float, float] | None = None
    gone: float = 1.0
    seen: bool = False
    seen_for: float = 0.0
    dim: float = 0.0

    def frame(self) -> Frame:
        keys = ("x", "z", "yaw", "target", "held", "seen")
        return {"t": self.time, "lit": list(self.lit), **{k: getattr(self, k) for k in keys}}


def begin(rand: Callable[[], float]) -> Watch:
    pool, lit = list(SEATS), []
    while len(lit) < MONITORS:
        lit.append(pool.pop(int(rand() * len(pool))))
    return Watch(lit)


def in_view(s: Watch, p: tuple[float, float]) -> bool:
    dx, dz = p[0] - s.x, p[1] - s.z
    d = max(0.05, math.hypot(dx, dz))
    if abs(wrap(bearing(dx, dz) - s.yaw)) > HALF_X + math.atan(0.2 / d):
        return False
    return math.atan(0.3 / d) > -HALF_Y and math.atan(-EYE / d) < HALF_Y


def aimed(s: Watch) -> str | None:
    best, least = None, 0.42
    for k in s.lit:
        side, row = map(int, k.split(":"))
        dx, dz = side * SCREEN_X - s.x, -row - s.z
        if math.hypot(dx, dz) > 2.6 or abs(dz) > 0.9:
            continue
        off = abs(wrap(bearing(dx, dz) - s.yaw))
        if off < least:
            best, least = k, off
    return best


def step(s: Watch, forward: int, yaw: float, use: bool, rand: Callable[[], float]) -> None:
    s.time += DT
    s.yaw = yaw
    nx, nz = s.x - math.sin(yaw) * forward * WALK * DT, s.z - math.cos(yaw) * forward * WALK * DT
    s.x = nx if X0 + BODY <= nx <= X1 - BODY else s.x
    s.z = nz if Z0 + BODY <= nz <= Z1 - BODY else s.z
    target = aimed(s)
    s.held = s.held + DT / HOLD if use and target and target == s.target else 0.0
    s.target = target
    if s.held >= 1:
        s.lit = [k for k in s.lit if k != target]
        s.held, s.target = 0.0, None
    if not s.lit and s.z < EXIT_Z:
        s.phase = "out"
        return
    off = MONITORS - len(s.lit)
    if s.it is None:
        s.dim, s.seen = max(0.0, s.dim - DT / DIM), False
        if off == 0:
            return
        s.gone -= DT
        if s.gone > 0:
            return
        d = FAR[0] + rand() * (FAR[1] - FAR[0])
        spots = [(0.0, min(Z1 - 0.3, max(Z0 + 0.3, z))) for z in (s.z + d, s.z - d)]
        spots = [p for p in spots if abs(p[1] - s.z) > 3.2 and not in_view(s, p)]
        if spots:
            s.it, s.seen_for = spots[int(rand() * len(spots))], 0.0
        return
    s.seen = in_view(s, s.it)
    if s.seen:
        s.seen_for += DT
        s.dim = min(1.0, max(0.0, (s.seen_for - STARE) / DIM))
        if s.dim >= 1:
            s.it, s.gone = None, GONE[0] + rand() * (GONE[1] - GONE[0])
        return
    s.seen_for, s.dim = max(0.0, s.seen_for - DT), max(0.0, s.dim - DT / DIM)
    d = math.hypot(s.it[0] - s.x, s.it[1] - s.z)
    if d <= CATCH_AT:
        s.phase = "caught"
        return
    go = min(d, (IT_SPEED + IT_SPEED_PER_OFF * off) * DT)
    s.it = (s.it[0] + (s.x - s.it[0]) / d * go, s.it[1] + (s.z - s.it[1]) / d * go)


# ---------------------------------------------------------------- 자동 플레이

Habit = Callable[[Watch, list[int], random.Random], list[int]]


def _toward_work(s: Watch, past: list[int], r: random.Random) -> list[int]:
    near = min((-float(k.split(":")[1]) for k in s.lit), key=lambda z: abs(z - s.z), default=-16.0)
    return [FRONT if near < s.z else BACK]


# 마지막 '버릇 없음'이 대조군이다. 여기서 50%를 크게 넘으면 재는 방법이 틀린 것이다
HABITS: dict[str, Habit] = {
    "앞 보고 뒤 보기 (원래 봇)": lambda s, past, r: [FRONT, BACK],
    "뒤만 보기": lambda s, past, r: [BACK],
    "번갈아 한 번씩": lambda s, past, r: [-past[-1] if past else BACK],
    "뒤 두 번, 앞 한 번": lambda s, past, r: [FRONT if len(past) % 3 == 2 else BACK],
    "다음 할 일 쪽": _toward_work,
    "버릇 없음 (대조군)": lambda s, past, r: [r.choice((FRONT, BACK))],
}


def play(
    seed: int,
    every: float | None,
    habit: Habit | None = None,
    slip: float = 0.0,
    done: list[int] | None = None,
) -> tuple[Watch, list[Frame]]:
    """rules.test.ts의 자동 플레이. habit이 없으면 원본 그대로다. slip은 버릇과 달리 볼 확률.

    done을 주면 실제로 끝까지 돌아본 쪽을 차례로 적는다 (find_looks가 맞게 찾는지 볼 때 쓴다).
    """
    rand, r = rng(seed), random.Random(seed)
    s = begin(rand)
    frames = [s.frame()]
    since, look, wait, n = 0.0, 0.0, every, 0
    looks: list[int] = []
    past: list[int] = []
    while s.phase == "play" and s.time < 600:
        since += DT
        spot = min((k.split(":") for k in s.lit), key=lambda k: abs(-int(k[1]) - s.z), default=None)
        if wait is not None and since > wait and not looks:
            looks, look = (habit(s, past, r) if habit else [FRONT, BACK]), 0.0
            if habit:
                looks = [r.choice((FRONT, BACK)) if r.random() < slip else v for v in looks]
                wait = (every or 0) * r.uniform(0.6, 1.4)
            past += looks
        forward, use = 0, False
        if looks:
            want = 0.0 if looks[0] == FRONT else math.pi
            if s.seen and s.it and math.hypot(s.it[0] - s.x, s.it[1] - s.z) < 5:
                look = 0.0
            elif abs(wrap(want - s.yaw)) < 0.1:
                look += DT
                if look > 0.35:
                    if done is not None:
                        done.append(looks[0])
                    looks, look, since = looks[1:], 0.0, 0.0
        else:
            z = -float(spot[1]) if spot else -16.4
            if abs(z - s.z) > 0.25:
                want, forward = (0.0 if z < s.z else math.pi), 1
            else:
                want, use = (math.pi / 2 if spot and int(spot[0]) < 0 else -math.pi / 2), True
        turn = wrap(want - s.yaw)
        yaw = s.yaw + math.copysign(min(abs(turn), 4.5 * DT), turn)
        step(s, forward if abs(turn) < 0.3 else 0, yaw, use, rand)
        n += 1
        if n % 3 == 0:
            frames.append(s.frame())  # 1초에 열 번
    return s, frames


# ---------------------------------------------------------------- 내보내기와 표


def export() -> dict[str, Any]:
    """브라우저에서 그대로 쓸 가중치와 식, 맞게 옮겼는지 볼 값. 가중치는 판마다 여기서 시작해 배운다."""
    looks = find_looks(play(3, 3.5, HABITS["뒤 두 번, 앞 한 번"], 0.15)[1])[:8]
    rows = replay(looks)
    return {
        "note": "자동 플레이로만 확인함. 사람 정확도는 미측정.",
        "look": {"zone": ZONE, "still": STILL, "dwell": DWELL, "rest": REST, "window": WINDOW},
        "formula": "p = 1/(1+exp(-clamp(w·x,-30,30))); w = w + rate*(y-p)*x - rate*decay*w",
        "rate": RATE,
        "decay": DECAY,
        "mix": {
            "y": "1=앞, 0=뒤",
            "guesses": GUESSES,
            "votes": "[1, 0, (1+last)/2, (1-last)/2, (1+nearest_lit)/2]",
            "w": [1.0] * len(GUESSES),
            "penalty": PENALTY,
            "formula": "p = sum(w*v)/sum(w); w = w*penalty^|y-v|; w = max(0.02, w/max(w))",
        },
        "side": {"y": "1=앞(yaw 0), 0=뒤(yaw π)", "features": SIDE_FEATURES, "w": [0.0] * len(SIDE_FEATURES)},
        "soon": {"y": "1=window초 안", "features": SOON_FEATURES, "w": [0.0] * len(SOON_FEATURES)},
        "check": {
            "looks": [vars(v) for v in looks],
            "p_mix": [v[0]["섞기"] for v in rows],
            "p_side": [v[0]["로지스틱"] for v in rows],
            "p_soon": [v[1]["로지스틱"] for v in rows],
            "y_side": [v[2] for v in rows],
            "y_soon": [v[3] for v in rows],
        },
    }


def table(rows: dict[str, Table], kind: str) -> str:
    models = SIDE_MODELS if kind == "side" else SOON_MODELS
    out = ["| 플레이 | 판 | 횟수 | " + " | ".join(models) + " |", "|" + "---|" * (len(models) + 3)]
    for name, t in rows.items():
        scores: dict[str, Score] = getattr(t, kind)
        cells = [f"{scores[m].rate:.0%}" if scores[m].n else "-" for m in models]
        out.append(f"| {name} | {t.games} | {scores['로지스틱'].n} | " + " | ".join(cells) + " |")
    return "\n".join(out)


def show(rows: dict[str, Table]) -> None:
    print("\n어느 쪽을 볼까\n" + table(rows, "side"))
    print(f"\n{WINDOW:g}초 안에 볼까\n" + table(rows, "soon"))


def main() -> int:
    ap = argparse.ArgumentParser(description="돌아보는 버릇 예측 비교")
    ap.add_argument("--logs", type=Path, help="기록 JSONL. 한 줄에 한 판")
    ap.add_argument("--games", type=int, default=200)
    ap.add_argument("--rounds", type=int, default=5, help="한 사람이 이어서 하는 판 수")
    ap.add_argument("--slip", type=float, default=0.15, help="봇이 버릇과 달리 볼 확률")
    ap.add_argument("--export", type=Path, help="가중치 JSON을 쓸 곳")
    args = ap.parse_args()
    if args.logs:
        lines = args.logs.read_text(encoding="utf-8").splitlines()
        rows = {args.logs.name: measure([json.loads(v)] for v in lines if v.strip())}
        print("들어온 기록으로 잰 값. 사람 기록인지는 파일을 만든 쪽에 확인한다.\n")
        show(rows)
    else:
        print("사람 기록 아님, 자동 플레이. 사람 정확도는 미측정.\n")

        def bots(habit: Habit, rounds: int) -> Iterable[list[list[Frame]]]:
            for i in range(args.games):
                yield [play(i * rounds + k + 1, 3.5, habit, args.slip)[1] for k in range(rounds)]

        print("## 판마다 새로 배우기")
        show({k: measure(bots(h, 1)) for k, h in HABITS.items()})
        print(f"\n## {args.rounds}판을 이어 배우고 마지막 판만 세기")
        show({k: measure(bots(h, args.rounds), only_last=True) for k, h in HABITS.items()})
    if args.export:
        args.export.write_text(json.dumps(export(), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
