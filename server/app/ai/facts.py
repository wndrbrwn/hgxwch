"""NPC가 지금 말해도 되는 사실만 조립한다 (CLAUDE.md 원칙 3).

- knows 중 아직 열리지 않은 비밀의 사실은 뺀다.
- never_say에 적힌 사실은 어떤 경우에도 뺀다. 프롬프트에는 사실 본문을 넣지 않는다.
- 열린 비밀은 사실 본문(또는 text)을 공개 사실로 더한다.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.ai.conditions import CondContext, UnsupportedCondition, evaluate
from app.content import ContentBundle
from app.content.schemas import Character


@dataclass(frozen=True)
class PublicFacts:
    facts: list[str]  # 말해도 되는 사실 본문
    lies: list[str]  # 거짓 주장 (아직 비밀이 안 열린 것만)
    revealed_secret_ids: list[str]
    withheld_fact_ids: frozenset[str]  # 검증기용: 이 사실의 내용은 새어 나오면 안 됨
    withheld_texts: tuple[str, ...] = ()
    # 검증기용 누설 낱말 (config/leak_terms.yaml). 숨긴 사실 것은 언제나, 모르는 사실 것은 되받기만 허용
    withheld_terms: tuple[str, ...] = ()
    unknown_terms: tuple[str, ...] = ()


def secret_open(npc: Character, secret_id: str, ctx: CondContext) -> bool:
    secret = next(s for s in npc.secrets if s.id == secret_id)
    try:
        return evaluate(secret.reveal_when, ctx)
    except UnsupportedCondition:
        return False


def _never_fact_ids(npc: Character) -> set[str]:
    return {x for x in npc.never_say if x.startswith("f_")}


def assemble(content: ContentBundle, npc: Character, ctx: CondContext) -> PublicFacts:
    text_of = {f.id: f.text for f in content.truth.facts}
    never = _never_fact_ids(npc)
    open_ids = [s.id for s in npc.secrets if secret_open(npc, s.id, ctx)]
    secret_facts = {s.fact for s in npc.secrets if s.fact}
    open_facts = {s.fact for s in npc.secrets if s.id in open_ids and s.fact}

    facts: list[str] = []
    public_ids: set[str] = set()
    for fid in npc.knows:
        if fid in never or (fid in secret_facts and fid not in open_facts):
            continue
        facts.append(text_of[fid])
        public_ids.add(fid)
    for s in npc.secrets:
        if s.id not in open_ids:
            continue
        if s.fact and s.fact not in never and s.fact not in npc.knows:
            facts.append(text_of[s.fact])
            public_ids.add(s.fact)
        elif s.text and not s.fact:
            facts.append(s.text)

    lies = [lie.claim for lie in npc.lies if lie.about not in open_facts]
    withheld = (secret_facts - open_facts) | never
    withheld_texts = tuple(text_of[f] for f in sorted(withheld) if f in text_of)
    # 사실 id 없이 문장으로만 적은 비밀도 열리기 전엔 새면 안 된다
    withheld_texts += tuple(s.text for s in npc.secrets if s.text and not s.fact and s.id not in open_ids)
    terms = content.leak_terms.terms
    withheld_terms = tuple(t for f in sorted(withheld) for t in terms.get(f, []))
    unknown_terms = tuple(
        t for f in sorted(terms) if f not in withheld and f not in public_ids for t in terms[f]
    )
    return PublicFacts(
        facts, lies, open_ids, frozenset(withheld), withheld_texts, withheld_terms, unknown_terms
    )
