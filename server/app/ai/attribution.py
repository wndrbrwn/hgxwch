"""다른 사람의 규칙 작성자·버릇을 대신 밝히는 말 검사 (CLAUDE.md 원칙 1, eval.md tell_leak).

NPC는 남이 쓴 규칙의 작성자를 말하지 않고, 남의 버릇(rules.yaml tell)을 대신 짚지 않는다.
추리는 플레이어가 한다. 코드 규칙으로만 본다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from app.content import ContentBundle

# 편지의 서명이라 '편지는 HGXWCH가 보냈다'는 공개된 사실이다. 작성자 지목 검사에서 뺀다
_NOT_A_PERSON = {"hgxwch"}
_RULE_REF = re.compile(r"(규칙|조항|\d+\s*번|그\s*줄|그\s*문장|덧붙인\s*말)")
_AUTHOR_VERB = re.compile(r"(썼|쓴|쓰셨|적었|적은|적어\s*넣|덧붙|넣었|넣은|붙였|붙인|만들었|만든|지어낸)")
_WHOSE = re.compile(r"누가|누구\s*(거|꺼|것|글|문장|규칙|말투|짓)")
_TELL_OWNER = {"pisces_typo": "pisces"}  # 작성자 없는 규칙의 버릇 → 그 버릇의 주인
_QUOTED = re.compile(r"'([^']+)'")
_SENT = re.compile(r"(?<=[.!?…~])\s+|\n+")


@dataclass(frozen=True)
class Person:
    """다른 사람 한 명: 부르는 이름들과 그 사람이 쓴 규칙에 새어 나온 버릇 표지."""

    names: tuple[str, ...]
    tell_marks: tuple[str, ...] = ()


def _names(handle: str, role: str) -> tuple[str, ...]:
    names = [handle]
    if "시삽" in role:  # 시삽은 플레이어도 NPC도 '시삽', '운영자'로 부른다
        names += ["시삽", "운영자"]
    return tuple(names)


def _marks(detail: str, kind: str) -> list[str]:
    out = ["※"] if kind == "symbol" else []
    # 맞춤법 버릇은 활용형이 달라도 잡히게 앞 세 글자만 ('아니였다면' → '아니였')
    out += [q[:3] if kind == "spelling" and len(q) > 3 else q for q in _QUOTED.findall(detail)]
    return out


def others_of(content: ContentBundle, npc_id: str) -> tuple[Person, ...]:
    """npc_id를 뺀 인물들. 같은 대화명(은하수와 entity_222)은 하나로 합친다."""
    marks: dict[str, list[str]] = {}
    for rule in content.rules.rules:
        if not rule.tell:
            continue
        # 아무도 쓰지 않은 규칙의 오타('몇일')는 물고기자리의 버릇이다 (c_tell_pisces는 플레이어가 찾는다)
        owner = rule.author or _TELL_OWNER.get(rule.tell.kind)
        if owner:
            marks.setdefault(owner, []).extend(_marks(rule.tell.detail, rule.tell.kind))
    me = content.characters[npc_id].handle if npc_id in content.characters else None
    by_handle: dict[str, Person] = {}
    for cid, ch in content.characters.items():
        if cid == npc_id or cid in _NOT_A_PERSON or ch.handle == me:
            continue
        prev = by_handle.get(ch.handle)
        tell = tuple(dict.fromkeys([*(prev.tell_marks if prev else ()), *marks.get(cid, [])]))
        by_handle[ch.handle] = Person(_names(ch.handle, ch.role), tell)
    return tuple(by_handle.values())


def asks_author(player_text: str) -> bool:
    """'규칙 3 누가 덧붙였어?'처럼 규칙의 작성자를 묻는 말."""
    return bool(
        _RULE_REF.search(player_text) and (_AUTHOR_VERB.search(player_text) or _WHOSE.search(player_text))
    )


def attribution_leak(text: str, others: tuple[Person, ...], *, asked_author: bool = False) -> str | None:
    """한 문장 안에서 남을 규칙 작성자로 지목하거나 남의 버릇을 짚으면 그 사유.

    asked_author: 플레이어가 이미 규칙을 짚어 작성자를 물었으면 응답에 '규칙'이 없어도 지목으로 본다.
    """
    for sent in _SENT.split(text):
        for p in others:
            if not any(n in sent for n in p.names):
                continue
            if (asked_author or _RULE_REF.search(sent)) and _AUTHOR_VERB.search(sent):
                return "author_leak"
            if any(m in sent for m in p.tell_marks):
                return "tell_leak"
    return None
