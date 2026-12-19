"""스토리 디렉터와 막힘 방지 힌트 (architecture 5.7, common.yaml hint_system).

- 새 사건을 만들지 않는다. 미리 정의된 단서·게시글·이벤트 안에서만 고른다.
- 선택은 전부 코드 규칙이다 (조건에 가장 가까운 잠긴 단서). LLM은 쓰지 않는다.
- 힌트는 "어디를 보라"만 가리킨다 (NPC가 먼저 꺼낼 주제, 읽을 게시글). 진상·작성자는 말하지 않는다.
- 선택할 때마다 근거를 `DirectorLog`로 남긴다 (`GameSession.director_log`).
- act_end_safety: 막 완료 조건이 마지막 밤 끝(04:00)까지 안 풀리면 해당 이벤트를 발동한다.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.ai.conditions import CondContext, UnsupportedCondition, evaluate
from app.content import ContentBundle
from app.content.schemas import Clue
from app.game.session import GameSession

INF = 10**6
# 힌트 단계: 1 = NPC가 주제를 먼저 꺼냄, 2 = 게시판 잡담 글 (hint_system.method 순서)
MAX_LEVEL = 2


@dataclass(frozen=True)
class HintDecision:
    clue_id: str
    level: int
    channel: str  # "npc" | "bbs"
    npc: str | None
    post_id: str | None
    topic: str  # 단서 이름. 진상이 아니라 "무엇을 보라"만 담는다


@dataclass(frozen=True)
class DirectorLog:
    """선택 근거. 디버그와 평가용이며 플레이어에게 보이지 않는다."""

    at: str  # 게임 시각 iso
    kind: str  # hint | safety | clue_sync
    target: str
    reason: str
    candidates: tuple[tuple[str, int], ...] = ()  # (단서 id, 남은 조건 수)


def _ctx(s: GameSession) -> CondContext:
    return CondContext(
        act=s.act,
        clock_hhmm=s.clock.now.strftime("%H:%M"),
        flags=frozenset(s.flags),
        clues=frozenset(s.clues),
    )


def _leaf_met(key: str, value: Any, s: GameSession) -> bool | None:
    """코드로 판정할 수 있는 잎 조건. 모르는 키는 None."""
    if key == "read_post":
        return value in s.read_posts
    if key == "clue":
        return value in s.clues
    if key == "flag":
        return value in s.flags
    return None


def distance(cond: dict[str, Any], s: GameSession) -> int:
    """풀리기까지 남은 잎 조건 수. 판정 불가한 조건이 필요하면 INF (힌트로 고르지 않는다)."""
    total = 0
    for key, value in cond.items():
        if key == "all":
            d = sum(distance(c, s) for c in value)
        elif key == "any":
            d = min((distance(c, s) for c in value), default=0)
        elif key == "not":
            d = INF
        else:
            met = _leaf_met(key, value, s)
            d = INF if met is None else 0 if met else 1
        total += d
    return min(total, INF)


def read_posts_in(cond: dict[str, Any]) -> list[str]:
    out: list[str] = []
    for key, value in cond.items():
        if key in ("all", "any"):
            for c in value:
                out += read_posts_in(c)
        elif key == "read_post":
            out.append(value)
    return out


class StoryDirector:
    def __init__(self, content: ContentBundle) -> None:
        self._c = content
        self._handles = {n.handle: i for i, n in content.characters.items()}

    # ------------------------------------------------------------------ 단서 동기화

    def sync_clues(self, s: GameSession) -> list[str]:
        """게시글을 읽는 등 코드로 판정되는 unlock_when이 풀린 단서를 얻는다. 새로 얻은 id를 돌려준다."""
        act = self._c.acts.get(f"act{s.act}")
        if act is None:
            return []
        got: list[str] = []
        for clue in act.clues:
            if clue.id in s.clues or clue.unlock_when is None:
                continue
            if distance(clue.unlock_when, s) == 0:
                s.clues.add(clue.id)
                got.append(clue.id)
                self._mark_progress(s)
                s.director_log.append(DirectorLog(s.clock.iso(), "clue_sync", clue.id, "unlock_when 충족"))
        return got

    # ------------------------------------------------------------------ 막힘 힌트

    @staticmethod
    def _mark_progress(s: GameSession) -> None:
        s.hint_anchor = s.clock.now

    def note_progress(self, s: GameSession) -> None:
        """플레이어가 단서를 얻는 등 진전이 있을 때 호출. 막힘 타이머를 다시 잰다."""
        self._mark_progress(s)

    def threshold_minutes(self, s: GameSession) -> int:
        return self._c.common.hint_system.thresholds_game_minutes.get(s.difficulty, 60)

    def stuck_minutes(self, s: GameSession) -> float:
        if s.hint_anchor is None:
            s.hint_anchor = s.clock.now
        return (s.clock.now - s.hint_anchor).total_seconds() / 60

    def candidates(self, s: GameSession) -> list[tuple[Clue, int]]:
        act = self._c.acts.get(f"act{s.act}")
        if act is None:
            return []
        out = []
        for clue in act.clues:
            if clue.id in s.clues or clue.unlock_when is None:
                continue
            d = distance(clue.unlock_when, s)
            if d < INF:
                out.append((clue, d))
        # 가까운 순, 같으면 content에 적힌 순서
        return sorted(out, key=lambda t: t[1])

    def poll(self, s: GameSession) -> HintDecision | None:
        """막혔으면 힌트 하나를 고른다. 난이도 임계가 0이면 힌트를 끈다 (악몽)."""
        limit = self.threshold_minutes(s)
        if limit <= 0 or not s.connected or self.stuck_minutes(s) < limit:
            return None
        cands = self.candidates(s)
        if not cands:
            return None
        clue, dist = cands[0]
        level = min(s.hint_levels.get(clue.id, 0) + 1, MAX_LEVEL)
        s.hint_levels[clue.id] = level
        posts = [p for p in read_posts_in(clue.unlock_when or {}) if p not in s.read_posts]
        post_id = posts[0] if posts else None
        npc = self._npc_for(s, clue, post_id)
        channel = "bbs" if level >= 2 and post_id else "npc"
        if channel == "npc" and npc is None:
            channel = "bbs" if post_id else "npc"
        decision = HintDecision(clue.id, level, channel, npc, post_id, clue.name)
        s.hint_anchor = s.clock.now  # 다음 힌트는 임계만큼 더 기다린 뒤
        s.director_log.append(
            DirectorLog(
                s.clock.iso(),
                "hint",
                clue.id,
                f"막힘 {limit}분 이상, 가장 가까운 단서 (남은 조건 {dist}), 단계 {level}/{channel}",
                tuple((c.id, d) for c, d in cands[:5]),
            )
        )
        return decision

    def _npc_for(self, s: GameSession, clue: Clue, post_id: str | None) -> str | None:
        """그 단서와 연결된 NPC: 읽을 글의 작성자, 없으면 단서를 주는 이벤트의 NPC."""
        if post_id and post_id in self._c.bbs:
            npc = self._handles.get(self._c.bbs[post_id].meta.handle)
            if npc:
                return npc
        act = self._c.acts[f"act{s.act}"]
        for ev in act.events:
            if ev.npc and _grants(ev, clue.id):
                return ev.npc
        return None

    # ------------------------------------------------------------------ 막 끝 안전장치

    def act_complete(self, s: GameSession) -> bool:
        act = self._c.acts.get(f"act{s.act}")
        if act is None or act.act_complete_when is None:
            return False
        try:
            return evaluate(act.act_complete_when, _ctx(s))
        except UnsupportedCondition:
            return False

    def safety_events(self, s: GameSession) -> list[str]:
        """막의 마지막 밤이 끝났는데 완료 조건이 안 풀렸으면, 모자란 조건을 주는 이벤트 id들.

        이미 발동한 이벤트는 다시 고르지 않는다 (진짜로 못 푸는 조건은 로그에만 남는다).
        """
        act = self._c.acts.get(f"act{s.act}")
        if act is None or act.act_complete_when is None or not s.clock.night_over:
            return []
        if s.clock.night.id != act.all_nights[-1].id or self.act_complete(s):
            return []
        picked: list[str] = []
        for kind, value in _unmet_leaves(act.act_complete_when, s):
            for ev in act.events:
                if ev.id in s.events_done or ev.id in picked:
                    continue
                if _grants(ev, value, kind):
                    picked.append(ev.id)
                    s.director_log.append(
                        DirectorLog(s.clock.iso(), "safety", ev.id, f"act_end_safety: {kind} {value} 미충족")
                    )
                    break
        return picked


def _effects(ev: Any) -> list[dict[str, Any]]:
    out = [*ev.effects, *ev.after]
    for o in ev.outcomes:
        out += o.effects
    return out


def _grants(ev: Any, target: str, kind: str = "clue") -> bool:
    name = "unlock_clue" if kind == "clue" else "set_flag"
    return any(e.get(name) == target for e in _effects(ev))


def _unmet_leaves(cond: dict[str, Any], s: GameSession) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    for key, value in cond.items():
        if key in ("all", "any"):
            for c in value:
                if distance(c, s) > 0:
                    out += _unmet_leaves(c, s)
                    if key == "any":
                        break
        elif key in ("clue", "flag") and _leaf_met(key, value, s) is False:
            out.append((key, value))
    return out
