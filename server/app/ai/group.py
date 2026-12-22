"""그룹 채팅 오케스트레이터 (architecture 5.5). 누가 말할지는 전부 코드 점수로 정한다.

- 점수: 언급됨, 관련 주제, 성격(수다/과묵), 최근 발화 간격. LLM은 쓰지 않는다.
- 한 턴에 NPC 발화는 최대 2개: 주 응답 1개 + 연쇄 반응 최대 1회.
- 아무도 대답하지 않는 턴도 정상이다. 다만 플레이어가 연달아 무시당하면 가장 점수 높은 사람이 답한다.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass

from app.content.schemas import Character
from app.game.session import ChatLine

MENTION = 100.0
TOPIC_PER_HIT = 3.0
TOPIC_CAP = 4
TALKATIVE = 3.0
QUIET = -3.0
BASE = 2.0
RECENT_PENALTY = 6.0  # 바로 직전에 말했으면 감점
FACE_TO_FACE = 50.0  # 마주 앉은 자리에서 방금 말한 사람. 이름을 부르면 그쪽이 먼저다
GAP_BONUS = 0.5  # 안 말한 줄 수당 가산 (상한 GAP_CAP줄)
GAP_CAP = 6
REPLY_THRESHOLD = 4.0
CHAIN_THRESHOLD = 7.0
CHAIN_MENTION = 100.0
FORCE_AFTER_IGNORED = 3  # 플레이어 발화가 이만큼 연달아 무시되면 한 명이 답한다

_SENT_COUNT = re.compile(r"한 번에\s*(\d)(?:\s*~\s*(\d))?\s*문장")
_STRIP = re.compile(r"[^0-9A-Za-z가-힣]")


@dataclass(frozen=True)
class Turn:
    npc: Character
    kind: str  # primary | chain
    score: float


def _bigrams(text: str) -> set[str]:
    s = _STRIP.sub("", text)
    return {s[i : i + 2] for i in range(len(s) - 1)}


def chattiness(npc: Character) -> float:
    """말수 성향. speech.rules의 '한 번에 N~M문장'에서 읽는다. 1문장이면 과묵, 3문장까지면 수다."""
    if npc.speech is None:
        return 0.0
    for rule in npc.speech.rules:
        m = _SENT_COUNT.search(rule)
        if m:
            top = int(m.group(2) or m.group(1))
            return QUIET if top <= 1 else TALKATIVE if top >= 3 else 0.0
    return 0.0


class GroupOrchestrator:
    def __init__(self, *, bonus: dict[str, float] | None = None) -> None:
        # 막·밤 연출용으로 특정 NPC에 가산점을 줄 때 쓴다 (예: 이벤트 힌트). 기본은 없음
        self._bonus = bonus or {}

    # ------------------------------------------------------------------ 점수

    @staticmethod
    def _gap(log: Sequence[ChatLine], npc: Character) -> int | None:
        """npc가 마지막으로 말한 뒤 지난 줄 수. 말한 적 없으면 None."""
        for back, line in enumerate(reversed(log)):
            if line.speaker == npc.handle:
                return back
        return None

    def score(self, npc: Character, text: str, log: Sequence[ChatLine]) -> float:
        total = BASE + chattiness(npc) + self._bonus.get(npc.id, 0.0)
        if npc.called_in(text):
            total += MENTION
        context = " ".join([npc.profile or "", *npc.daily_life])
        hits = len(_bigrams(text) & _bigrams(context))
        total += TOPIC_PER_HIT * min(hits, TOPIC_CAP)
        gap = self._gap(log, npc)
        if gap is None:
            total += GAP_BONUS * GAP_CAP
        elif gap <= 1:
            total -= RECENT_PENALTY
        else:
            total += GAP_BONUS * min(gap - 1, GAP_CAP)
        return total

    @staticmethod
    def _ignored_streak(log: Sequence[ChatLine], player: str) -> int:
        n = 0
        for line in reversed(log):
            if line.speaker != player:
                break
            n += 1
        return n

    # ------------------------------------------------------------------ 선택

    def pick_primary(
        self,
        present: Sequence[Character],
        text: str,
        log: Sequence[ChatLine],
        player: str,
        *,
        force: bool = False,
        facing: str | None = None,
    ) -> Turn | None:
        """force면 아무도 끌리지 않는 말이어도 가장 점수 높은 사람이 답한다.

        facing은 방금 말해서 플레이어가 마주 보고 있는 사람의 대화명 (PC방).
        """
        if not present:
            return None
        ranked = sorted(
            (
                (self.score(n, text, log) + (FACE_TO_FACE if n.handle == facing else 0.0), i, n)
                for i, n in enumerate(present)
            ),
            key=lambda t: (-t[0], t[1]),
        )
        top_score, _, top = ranked[0]
        mentioned = top.called_in(text)
        if force or top_score >= REPLY_THRESHOLD or mentioned:
            return Turn(top, "primary", top_score)
        if self._ignored_streak(log, player) >= FORCE_AFTER_IGNORED:
            return Turn(top, "primary", top_score)
        return None

    def pick_chain(
        self,
        present: Sequence[Character],
        first: Turn,
        first_text: str,
        player_text: str,
        log: Sequence[ChatLine],
    ) -> Turn | None:
        """첫 발화에 이어 반응할 사람. 연쇄는 한 번뿐이라 호출해도 이 결과로 또 연쇄하지 않는다."""
        best: Turn | None = None
        for n in present:
            if n.id == first.npc.id:
                continue
            s = self.score(n, first_text, log)
            if n.called_in(first_text):
                s += CHAIN_MENTION
            if n.called_in(player_text):  # 플레이어가 같이 부른 사람
                s += CHAIN_MENTION
            if s >= CHAIN_THRESHOLD and (best is None or s > best.score):
                best = Turn(n, "chain", s)
        return best
