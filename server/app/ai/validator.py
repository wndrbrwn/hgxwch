"""응답 검증기 인터페이스. NPC 응답은 반드시 이 검증을 거친다 (CLAUDE.md 원칙 2).

NpcDialogue는 검증기를 필수 인자로 받아 우회 경로가 없다.
BaselineValidator는 최소한의 자리표시자다. 누설·시대·사실 모순 검사는 '응답 검증기 v1' 작업에서 채운다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Protocol


@dataclass(frozen=True)
class Verdict:
    ok: bool
    reason: str = ""


@dataclass(frozen=True)
class ValidationContext:
    npc_id: str
    withheld_fact_ids: frozenset[str] = field(default_factory=frozenset)
    max_sentences: int = 3


class ReplyValidator(Protocol):
    def check(self, text: str, ctx: ValidationContext) -> Verdict: ...


_META = re.compile(r"(AI|인공지능|언어\s*모델|챗봇|LLM|프롬프트)", re.IGNORECASE)


class BaselineValidator:
    """빈 응답, 너무 긴 응답, 게임 밖 말투만 막는다."""

    max_chars = 140

    def check(self, text: str, ctx: ValidationContext) -> Verdict:
        stripped = text.strip()
        if not stripped:
            return Verdict(False, "empty")
        if len(stripped) > self.max_chars:
            return Verdict(False, "too_long")
        if _META.search(stripped):
            return Verdict(False, "meta_word")
        return Verdict(True)
