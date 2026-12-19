"""content 조건(Condition) 평가기. 아직 지원하지 않는 키는 UnsupportedCondition.

호출하는 쪽은 UnsupportedCondition을 "조건 불충족"으로 취급해, 비밀이 실수로 열리지 않게 한다.
(not 안에서 모르는 키가 참으로 뒤집히는 일을 막으려고 False를 돌려주지 않고 예외로 올린다.)
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


class UnsupportedCondition(Exception):
    pass


@dataclass(frozen=True)
class CondContext:
    act: int
    clock_hhmm: str
    trust: int = 0
    flags: frozenset[str] = field(default_factory=frozenset)
    clues: frozenset[str] = field(default_factory=frozenset)


def _hhmm_minutes(text: str) -> int:
    h, m = text.split(":")
    return int(h) * 60 + int(m)


def _clock_key(hhmm: str) -> int:
    """밤은 23시에 시작해 새벽으로 넘어가므로, 12시 이전은 하루를 넘긴 것으로 센다."""
    minutes = _hhmm_minutes(hhmm)
    return minutes + 24 * 60 if minutes < 12 * 60 else minutes


def evaluate(cond: dict[str, Any], ctx: CondContext) -> bool:
    for key, value in cond.items():
        if key == "all":
            ok = all(evaluate(c, ctx) for c in value)
        elif key == "any":
            ok = any(evaluate(c, ctx) for c in value)
        elif key == "not":
            ok = not evaluate(value, ctx)
        elif key == "act_gte":
            ok = ctx.act >= int(value)
        elif key == "trust_gte":
            ok = ctx.trust >= int(value)
        elif key == "trust_lte":
            ok = ctx.trust <= int(value)
        elif key == "flag":
            ok = value in ctx.flags
        elif key == "clue":
            ok = value in ctx.clues
        elif key == "time_gte":
            ok = _clock_key(ctx.clock_hhmm) >= _clock_key(value)
        elif key == "time_lte":
            ok = _clock_key(ctx.clock_hhmm) <= _clock_key(value)
        else:
            raise UnsupportedCondition(key)
        if not ok:
            return False
    return True
