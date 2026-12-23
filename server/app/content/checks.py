"""content 교차 검사: id 중복, id 참조, 인물·규칙 정합성, 원칙 위반.

오류(error): 시작을 막는다. 정의되지 않은 id 참조, 중복 id, 데이터끼리 모순, 오타로 보이는 키.
경고(warning): 사람이 판단할 것. README 문법에 없는 키, 미작성 게시글, 설정하는 곳이 없는 flag 등.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable, Iterator
from typing import TYPE_CHECKING, Any

from app.content.grammar import (
    Def,
    Ref,
    check_condition_vocab,
    check_effect_vocab,
    check_step_vocab,
    condition_refs,
    effect_refs,
)

if TYPE_CHECKING:
    from app.content.loader import ContentBundle, Report
    from app.content.schemas import Event, ReactionEvent

# 정의되지 않으면 오류인 참조 종류
ERROR_REF_KINDS = frozenset(
    {
        "clue",
        "event",
        "secret",
        "fact",
        "rule",
        "version",
        "topic",
        "npc",
        "scene",
        "choice",
        "config",
        "post",
    }
)


class _Collector:
    """content 전체를 훑으며 참조(Ref)와 정의(Def)를 모은다."""

    def __init__(self, report: Report) -> None:
        self.report = report
        self.refs: list[Ref] = []
        self.defs: list[Def] = []
        self._warned_vocab: set[tuple[str, str]] = set()

    def add(self, items: Iterable[Ref | Def]) -> None:
        for item in items:
            (self.refs if isinstance(item, Ref) else self.defs).append(item)

    def condition(self, cond: dict[str, Any] | None, where: str, scope: str | None) -> None:
        if not cond:
            return
        for issue in check_condition_vocab(cond, where):
            self._vocab(issue.severity, issue.kind, issue.key, issue.where)
        self.add(condition_refs(cond, where, scope))

    def effects(self, effects: list[dict[str, Any]], where: str) -> None:
        for i, eff in enumerate(effects):
            w = f"{where}[{i}]"
            for issue in check_effect_vocab(eff, w):
                self._vocab(issue.severity, issue.kind, issue.key, issue.where)
            self.add(effect_refs(eff, w))

    def steps(self, steps: list[dict[str, Any]], where: str) -> None:
        for i, step in enumerate(steps):
            w = f"{where}[{i}]"
            for issue in check_step_vocab(step, w):
                self._vocab(issue.severity, issue.kind, issue.key, issue.where)
            self.add(effect_refs(step, w))

    def _vocab(self, severity: str, kind: str, key: str, where: str) -> None:
        if severity == "error":
            self.report.error(f"unknown_{kind}_key", where, f"알 수 없는 {kind} 키: {key}")
        elif (kind, key) not in self._warned_vocab:
            # README에 없는 키는 키마다 한 번만 알린다 (첫 위치)
            self._warned_vocab.add((kind, key))
            self.report.warning(
                f"undocumented_{kind}_key", where, f"content/README.md 문법 요약에 없는 {kind} 키: {key}"
            )


def run_checks(b: ContentBundle, report: Report) -> None:
    c = _Collector(report)
    defined = _collect_definitions(b, report)
    _walk_acts(b, c)
    _walk_common(b, c)
    _walk_memo(b, c)
    _walk_characters(b, c)
    _walk_rules(b, c)
    _walk_truth(b, c)
    _check_refs(c, defined, b, report)
    _check_flags(c, report)
    _check_clue_reachability(b, c, defined, report)
    _check_rule_consistency(b, report)
    _check_characters(b, report)
    _check_bbs(b, report)
    _check_logs(b, report)
    _check_fallback(b, report)
    _check_leak_terms(b, report)
    _check_chatter(b, report)


# ----------------------------------------------------------------------------- 정의 모으기


def _dupes(kind: str, items: Iterable[tuple[str, str]], report: Report) -> set[str]:
    seen: dict[str, str] = {}
    for value, where in items:
        if value in seen:
            report.error("duplicate_id", where, f"{kind} id 중복: {value} (처음: {seen[value]})")
        else:
            seen[value] = where
    return set(seen)


def _collect_definitions(b: ContentBundle, report: Report) -> dict[str, set[str]]:
    d: dict[str, set[str]] = {}

    clue_items: list[tuple[str, str]] = []
    event_items: list[tuple[str, str]] = []
    for act in b.acts.values():
        clue_items += [(cl.id, f"acts/{act.id}.yaml:clues") for cl in act.clues]
        event_items += [(ev.id, f"acts/{act.id}.yaml:events") for ev in act.events]
    clue_items += [(cl.id, "acts/common.yaml:tell_clues") for cl in b.common.tell_clues]
    clue_items += [(cl.id, "acts/common.yaml:reaction_clues") for cl in b.common.reaction_clues]
    event_items += [(ev.id, "acts/common.yaml:reaction_events") for ev in b.common.reaction_events]
    d["clue"] = _dupes("clue", clue_items, report)
    d["event"] = _dupes("event", event_items, report)

    d["fact"] = _dupes("fact", [(f.id, "facts/truth.yaml:facts") for f in b.truth.facts], report)
    d["rule"] = _dupes("rule", [(r.id, "rules/rules.yaml:rules") for r in b.rules.rules], report)
    d["version"] = _dupes("version", [(v.id, "rules/rules.yaml:versions") for v in b.rules.versions], report)
    d["secret"] = _dupes(
        "secret",
        [(s.id, f"characters/{ch.id}.yaml:secrets") for ch in b.characters.values() for s in ch.secrets],
        report,
    )
    d["npc"] = set(b.characters)
    d["topic"] = {t for act in b.acts.values() for t in act.topics}
    for act in b.acts.values():
        d[f"topic:{act.id}"] = set(act.topics)
    d["scene"] = {s.id for act in b.acts.values() for s in act.scenes}
    d["post"] = set(b.bbs) | {
        p.id for act in b.acts.values() if act.bbs_posts for p in act.bbs_posts.required
    }
    d["log"] = {f.id for act in b.acts.values() if act.dawn_archive for f in act.dawn_archive.files}
    d["config"] = _config_paths(b)
    # choice는 효과에서 Def로 모은다 (_check_refs)
    return d


def _config_paths(b: ContentBundle) -> set[str]:
    """'difficulty.wait_player_sec'처럼 content가 설정값을 가리킬 때 쓸 수 있는 경로."""
    paths: set[str] = set()
    for mode in b.difficulty.modes.values():
        for name, value in mode.model_dump().items():
            paths.add(f"difficulty.{name}")
            if isinstance(value, dict):
                paths |= {f"difficulty.{name}.{k}" for k in value}
    return paths


# ----------------------------------------------------------------------------- 훑기


def _walk_event(c: _Collector, ev: Event | ReactionEvent, where: str, scope: str | None) -> None:
    c.condition(ev.when, f"{where}.when", scope)
    c.steps(ev.sequence, f"{where}.sequence")
    c.effects(ev.effects, f"{where}.effects")
    if hasattr(ev, "after"):
        c.steps(ev.after, f"{where}.after")
        c.effects(ev.on_start, f"{where}.on_start")
        for o in ev.outcomes:
            c.condition(o.when, f"{where}.outcomes.{o.id}.when", scope)
            c.effects(o.effects, f"{where}.outcomes.{o.id}.effects")
        if ev.npc:
            c.add([Ref("npc", ev.npc, f"{where}.npc")])
        if ev.secret:
            c.add([Ref("secret", ev.secret, f"{where}.secret")])
        if ev.scene:
            c.add([Ref("scene", ev.scene, f"{where}.scene")])
        c.add(Ref("rule", r, f"{where}.tests_rules") for r in ev.tests_rules)


def _walk_acts(b: ContentBundle, c: _Collector) -> None:
    for act in b.acts.values():
        base = f"acts/{act.id}.yaml"
        for ev in act.events:
            _walk_event(c, ev, f"{base}:{ev.id}", act.id)
        for cl in act.clues:
            c.condition(cl.unlock_when, f"{base}:{cl.id}.unlock_when", act.id)
            if cl.unlock_when:
                c.add([Def("clue_unlock", cl.id, f"{base}:{cl.id}.unlock_when")])
        for p in act.presence_list():
            c.add([Ref("npc", p.npc, f"{base}:presence")])
        for npc in act.offline_cast:
            if not npc.endswith("_seat"):
                c.add([Ref("npc", npc, f"{base}:offline_cast")])
        if act.bbs_posts:
            for post in act.bbs_posts.required:
                c.add([Ref("npc", post.author, f"{base}:bbs_posts.{post.id}.author")])
        if act.dawn_archive:
            for f in act.dawn_archive.files:
                if f.clue:
                    w = f"{base}:dawn_archive.{f.id}"
                    c.add([Ref("clue", f.clue, w), Def("clue_unlock", f.clue, w)])
        c.condition(act.act_complete_when, f"{base}:act_complete_when", act.id)
        if act.next_act and act.next_act not in b.acts:
            c.report.error("ref_missing", f"{base}:next_act", f"없는 막: {act.next_act}")
        if act.endings:
            for e in act.endings.items:
                c.condition(e.when, f"{base}:endings.{e.id}.when", act.id)


def _walk_common(b: ContentBundle, c: _Collector) -> None:
    base = "acts/common.yaml"
    for tc in b.common.tell_clues:
        w = f"{base}:tell_clues.{tc.id}"
        c.add(Ref("rule", r, w) for r in tc.rules)
        c.condition(tc.unlock_when, f"{w}.unlock_when", None)
        if tc.unlock_when:
            c.add([Def("clue_unlock", tc.id, w)])
        for seen in tc.requires_seen:
            kind, _, value = seen.partition(":")
            match kind:
                case "letter":
                    c.add([Ref("rule", value, f"{w}.requires_seen")])
                case "post":
                    c.add([Ref("post", value, f"{w}.requires_seen")])
                case "log":
                    c.add([Ref("log", value, f"{w}.requires_seen")])
                case "chat":
                    pass  # 대화 표식은 아직 정의 목록이 없다
                case _:
                    c.report.error("requires_seen_kind", f"{w}.requires_seen", f"알 수 없는 종류: {seen}")
    for ev in b.common.reaction_events:
        _walk_event(c, ev, f"{base}:{ev.id}", None)


def _walk_memo(b: ContentBundle, c: _Collector) -> None:
    nights = {n.id: act.id for act in b.acts.values() for n in act.all_nights}
    base = "config/memo.yaml"
    _dupes("할 일", [(m.id, base) for m in b.memo], c.report)
    for m in b.memo:
        for n in m.nights:
            if n not in nights:
                c.report.error("ref_missing", f"{base}:{m.id}.nights", f"없는 밤: {n}")
        for name in ("when", "done_when", "gone_when"):
            c.condition(getattr(m, name), f"{base}:{m.id}.{name}", nights.get(m.nights[0]))


def _walk_characters(b: ContentBundle, c: _Collector) -> None:
    for ch in b.characters.values():
        base = f"characters/{ch.id}.yaml"
        c.add(Ref("fact", f, f"{base}:knows") for f in ch.knows)
        c.add(Ref("fact", lie.about, f"{base}:lies") for lie in ch.lies)
        c.add(Ref("rule", r, f"{base}:rules_written") for r in ch.rules_written)
        if ch.target_of:
            c.add([Ref("rule", ch.target_of, f"{base}:target_of")])
        for s in ch.secrets:
            w = f"{base}:secrets.{s.id}"
            if s.fact:
                c.add([Ref("fact", s.fact, w)])
            if s.rule_author:
                c.add([Ref("rule", s.rule_author, w)])
            c.condition(s.reveal_when, f"{w}.reveal_when", None)
        for item in ch.never_say:
            if item.startswith("f_"):
                c.add([Ref("fact", item, f"{base}:never_say")])
        for ap in ch.appearances:
            c.add([Ref("event", ap.event, f"{base}:appearances")])


def _walk_rules(b: ContentBundle, c: _Collector) -> None:
    base = "rules/rules.yaml"
    for r in b.rules.rules:
        c.add([Ref("version", r.first_version, f"{base}:{r.id}.first_version")])
        if r.reaction:
            c.add([Ref("event", r.reaction.event, f"{base}:{r.id}.reaction")])
        if r.author:
            c.add([Ref("npc", r.author, f"{base}:{r.id}.author")])
    for v in b.rules.versions:
        c.add(Ref("rule", r, f"{base}:versions.{v.id}") for r in v.rules)
    for ev_id in b.rules.reactions:
        c.add([Ref("event", ev_id, f"{base}:reactions")])
    c.add(
        Ref("rule", r, "config/difficulty.yaml:excluded_from_count") for r in b.difficulty.excluded_from_count
    )


def _walk_truth(b: ContentBundle, c: _Collector) -> None:
    for tw in b.truth.twists:
        c.add(Ref("fact", f, f"facts/truth.yaml:twists.{tw.id}") for f in tw.reveals)
    for ch in b.characters.values():
        if ch.real_name_ref:
            key = ch.real_name_ref.removeprefix("real_names.")
            if key not in b.truth.real_names:
                c.report.error("ref_missing", f"characters/{ch.id}.yaml:real_name_ref", f"없는 본명: {key}")


# ----------------------------------------------------------------------------- 참조 검사


def _check_refs(c: _Collector, defined: dict[str, set[str]], b: ContentBundle, report: Report) -> None:
    defined = dict(defined)
    from app.game.recall import TOPICS as RECALL_TOPICS  # game이 content를 다시 불러오므로 늦게 가져온다

    defined["recall"] = set(RECALL_TOPICS)
    defined["choice"] = {d.value for d in c.defs if d.kind == "choice"}
    reported: set[tuple[str, str, str]] = set()
    for ref in c.refs:
        if ref.kind == "flag":
            continue
        pool = defined.get(f"topic:{ref.scope}") if ref.kind == "topic" and ref.scope else None
        if pool is None:
            pool = defined.get(ref.kind, set())
        if ref.value in pool:
            continue
        key = (ref.kind, ref.value, ref.where)
        if key in reported:
            continue
        reported.add(key)
        scope_note = f" ({ref.scope} topics 기준)" if ref.kind == "topic" and ref.scope else ""
        if ref.kind in ERROR_REF_KINDS:
            report.error("ref_missing", ref.where, f"정의되지 않은 {ref.kind}: {ref.value}{scope_note}")
        else:
            report.warning("ref_missing", ref.where, f"정의되지 않은 {ref.kind}: {ref.value}")


# content의 set_flag가 아니라 서버 코드가 세우는 flag. 여기 없는 이름을 코드에 추가하면 같이 적는다
CODE_SET_FLAGS = frozenset(
    {
        "confessed_all",  # app/game/topics.py TopicTracker: 고백 세 갈래가 다 모였을 때
        "eunhasu_said_only_ok",  # app/game/endings.py: 다 고백하지 않고 은하수에게 말했을 때
    }
)


def _check_flags(c: _Collector, report: Report) -> None:
    set_flags = {d.value for d in c.defs if d.kind == "flag"} | CODE_SET_FLAGS
    used: dict[str, str] = {}
    for ref in c.refs:
        if ref.kind == "flag":
            used.setdefault(ref.value, ref.where)
    for flag, where in sorted(used.items()):
        if flag not in set_flags:
            report.warning("flag_never_set", where, f"set_flag 하는 곳이 없는 flag: {flag}")


def _check_clue_reachability(
    b: ContentBundle, c: _Collector, defined: dict[str, set[str]], report: Report
) -> None:
    unlocked = {d.value for d in c.defs if d.kind == "clue_unlock"}
    for clue in sorted(defined["clue"] - unlocked):
        report.warning("clue_unreachable", clue, "해금하는 효과나 unlock_when이 없는 단서")


# ----------------------------------------------------------------------------- 데이터 정합성


def _check_rule_consistency(b: ContentBundle, report: Report) -> None:
    base = "rules/rules.yaml"
    rules = {r.id: r for r in b.rules.rules}

    # 작성자 ↔ 인물 rules_written
    for r in rules.values():
        if r.author and r.author in b.characters and r.id not in b.characters[r.author].rules_written:
            report.error(
                "rule_author_mismatch", f"{base}:{r.id}", f"author={r.author}인데 인물의 rules_written에 없음"
            )
    for ch in b.characters.values():
        for rid in ch.rules_written:
            if rid in rules and rules[rid].author != ch.id:
                report.error(
                    "rule_author_mismatch",
                    f"characters/{ch.id}.yaml:rules_written",
                    f"{rid}의 author는 {rules[rid].author}",
                )

    # 버전: 규칙이 처음 나오는 버전 == first_version, 이후 버전에서 빠지지 않음
    first_seen: dict[str, str] = {}
    prev: set[str] = set()
    for v in b.rules.versions:
        cur = set(v.rules)
        dropped = prev - cur
        if dropped:
            report.error(
                "version_dropped_rule",
                f"{base}:versions.{v.id}",
                f"이전 버전에 있던 규칙이 빠짐: {sorted(dropped)}",
            )
        for rid in v.rules:
            first_seen.setdefault(rid, v.id)
        prev = cur
    for r in rules.values():
        if first_seen.get(r.id) != r.first_version:
            report.error(
                "version_first_mismatch",
                f"{base}:{r.id}",
                f"first_version={r.first_version}인데 처음 나오는 버전은 {first_seen.get(r.id)}",
            )
    for s in b.rules.struck:
        holders = [v.id for v in b.rules.versions if s.no in v.struck]
        if s.first_version not in holders:
            report.error(
                "version_first_mismatch", f"{base}:struck.{s.no}", f"{s.first_version}의 struck에 없음"
            )

    # 반응 이벤트: 규칙의 reaction.event가 그 규칙을 when.rules로 받는지
    reaction_rules: dict[str, set[str]] = {}
    for ev in b.common.reaction_events:
        if ev.when and "rules" in ev.when:
            reaction_rules[ev.id] = set(ev.when["rules"])
    for r in rules.values():
        if r.reaction and r.reaction.event in reaction_rules and r.id not in reaction_rules[r.reaction.event]:
            report.error(
                "reaction_mismatch", f"{base}:{r.id}", f"{r.reaction.event}의 when.rules에 {r.id}가 없음"
            )
    for ev_id, rids in reaction_rules.items():
        for rid in rids:
            if rid in rules and (rules[rid].reaction is None or rules[rid].reaction.event != ev_id):
                report.error(
                    "reaction_mismatch",
                    f"acts/common.yaml:{ev_id}",
                    f"{rid}의 reaction.event가 {ev_id}가 아님",
                )
    for ev_id in b.rules.reactions:
        if ev_id not in reaction_rules and ev_id not in {e.id for e in b.common.reaction_events}:
            report.error("ref_missing", f"{base}:reactions", f"common.yaml에 없는 반응 이벤트: {ev_id}")

    # tell 단서가 가리키는 규칙에 tell이 있는지
    for tc in b.common.tell_clues:
        for rid in tc.rules:
            if rid in rules and rules[rid].tell is None:
                report.error("tell_missing", f"acts/common.yaml:{tc.id}", f"{rid}에 tell이 없음")

    # footer의 '규칙이 열두 개' 같은 숫자는 사람이 확인한다
    numbers = sorted(r.no for r in rules.values())
    if numbers != list(range(1, len(numbers) + 1)):
        report.error("rule_numbers", base, f"규칙 번호가 1부터 연속이 아님: {numbers}")


def _check_characters(b: ContentBundle, report: Report) -> None:
    for ch in b.characters.values():
        base = f"characters/{ch.id}.yaml"
        knows = set(ch.knows)
        never = {x for x in ch.never_say if x.startswith("f_")}
        # 원칙 3: 말하면 안 되는 사실을 알고 있으면 프롬프트에 들어간다
        for f in sorted(knows & never):
            report.error("never_say_conflict", base, f"{f}가 knows와 never_say에 동시에 있음")
        for s in ch.secrets:
            if s.fact and s.fact in never:
                report.error(
                    "never_say_conflict", f"{base}:secrets.{s.id}", f"공개할 비밀 {s.fact}가 never_say에 있음"
                )
            if s.fact and s.fact not in knows:
                report.warning("secret_fact_not_known", f"{base}:secrets.{s.id}", f"{s.fact}가 knows에 없음")
        for lie in ch.lies:
            if lie.about not in knows:
                report.warning("lie_fact_not_known", f"{base}:lies", f"{lie.about}가 knows에 없음")
        # 원칙 1: never_say는 검증기가 코드로 검사한다. 자유 문장은 코드로 못 잡는다
        for item in ch.never_say:
            if not (item.startswith("f_") or item == "real_names.*"):
                report.warning("never_say_freeform", f"{base}:never_say", f"사실 id가 아닌 자유 문장: {item}")
        if ch.uses_llm and ch.id not in _fallback_npcs(b):
            report.warning("fallback_missing", base, "fallback 대사가 하나도 없음")


def _fallback_npcs(b: ContentBundle) -> set[str]:
    return {npc for fb in b.fallback.values() for npc in fb.by_npc}


_LOG_QUOTE = re.compile(r"([^\s:'.,+]+): '([^']+)'")
FILLER_PREFIX = "log_f_"
_FILLER_ID = re.compile(r"^log_f_\d{6}(_\d{4})?$")


def _check_log_names(where: str, body: str, names: list[str], report: Report) -> None:
    for name in names:
        if name in body:
            report.error("log_real_name", where, f"본명이 들어 있음: {name}")


def _check_logs(b: ContentBundle, report: Report) -> None:
    """자료실 로그 본문: 선언된 파일인지, summary에 인용된 대사가 본문에 그대로 있는지, 본명이 없는지."""
    files = {f.id: f for act in b.acts.values() if act.dawn_archive for f in act.dawn_archive.files}
    names = [v for k, v in b.truth.real_names.items() if k != "player" and not v.startswith("{")]
    filler_slots = sum(f.count or 0 for f in files.values())
    fillers = [i for i in b.logs if i.startswith(FILLER_PREFIX)]
    for log_id, lines in sorted(b.logs.items()):
        where = f"logs/{log_id}.log"
        if log_id.startswith(FILLER_PREFIX):
            where = f"logs/filler/{log_id}.log"
            if not _FILLER_ID.match(log_id):
                report.error("log_filler_id", where, "일상 로그 id는 log_f_YYMMDD(_HHMM)")
            _check_log_names(where, "\n".join(lines), names, report)
            continue
        file = files.get(log_id)
        if file is None or file.count is not None:
            report.error("ref_missing", where, "dawn_archive.files에 없는 로그")
            continue
        body = "\n".join(lines)
        for _who, said in _LOG_QUOTE.findall(file.summary or ""):
            # 앞말은 화자일 수도, '줄', '메모' 같은 설명일 수도 있어 대사만 맞춘다
            if not any(said in line for line in lines):
                report.error("log_summary_mismatch", where, f"summary 인용이 본문에 없음: {said}")
        _check_log_names(where, body, names, report)
    if len(fillers) != filler_slots:
        msg = f"일상 로그 {len(fillers)}개 ≠ 자리 {filler_slots}개"
        report.warning("log_filler_count", "acts:dawn_archive", msg)
    for log_id, file in sorted(files.items()):
        if file.count is None and log_id not in b.logs:
            report.warning("log_not_written", "acts:dawn_archive", f"본문 파일이 없음: {log_id}")


def _check_bbs(b: ContentBundle, report: Report) -> None:
    declared = {p.id: (act.id, p) for act in b.acts.values() if act.bbs_posts for p in act.bbs_posts.required}
    for post_id, (act_id, ref) in sorted(declared.items()):
        post = b.bbs.get(post_id)
        if post is None:
            report.warning("bbs_not_written", f"acts/{act_id}.yaml:bbs_posts", f"본문 파일이 없음: {post_id}")
            continue
        if post.meta.author != ref.author:
            report.error("bbs_mismatch", post.path, f"author {post.meta.author} ≠ 막 목록 {ref.author}")
        if post.meta.date != ref.date:
            report.error("bbs_mismatch", post.path, f"date {post.meta.date} ≠ 막 목록 {ref.date}")
    for post in b.bbs.values():
        ch = b.characters.get(post.meta.author)
        if ch is None:
            report.error("ref_missing", post.path, f"없는 작성자: {post.meta.author}")
        elif post.meta.handle != ch.handle:
            report.error("bbs_mismatch", post.path, f"handle {post.meta.handle} ≠ 인물 {ch.handle}")
        if post.meta.id not in declared and _filler_act(post.meta.id) is None:
            report.warning("bbs_not_declared", post.path, "어느 막의 bbs_posts에도 없음")
    # filler 글: id가 bbs_a{막}_f_* 이면 그 막의 filler 몫이다. filler가 없는 막이거나 수를 넘으면 경고
    used: dict[str, int] = {}
    for post in b.bbs.values():
        act_id = _filler_act(post.meta.id)
        if act_id is None:
            continue
        act = b.acts.get(act_id)
        if act is None or act.bbs_posts is None or act.bbs_posts.filler is None:
            report.warning("bbs_filler_undeclared", post.path, f"{act_id}에 filler 선언이 없음")
            continue
        used[act_id] = used.get(act_id, 0) + 1
        if used[act_id] == act.bbs_posts.filler.count + 1:
            report.warning(
                "bbs_filler_over", post.path, f"{act_id} filler {act.bbs_posts.filler.count}개를 넘음"
            )


def _filler_act(post_id: str) -> str | None:
    m = re.match(r"^bbs_a(\d)_f_", post_id)
    return f"act{m.group(1)}" if m else None


def _check_fallback(b: ContentBundle, report: Report) -> None:
    topics = {t for act in b.acts.values() for t in act.topics}
    for name, fb in b.fallback.items():
        act = b.acts.get(name)
        for npc, by_topic in fb.by_npc.items():
            where = f"fallback/{name}.yaml:{npc}"
            if npc not in b.characters:
                report.error("ref_missing", where, f"없는 인물: {npc}")
            elif not b.characters[npc].uses_llm:
                report.warning("fallback_script_npc", where, "스크립트 전용 존재에게 fallback이 있음")
            pool = set(act.topics) if act else topics
            for topic in by_topic:
                if topic != "default" and topic not in pool:
                    report.error("ref_missing", where, f"정의되지 않은 topic: {topic}")


def iter_issues_by_code(report: Report) -> Iterator[tuple[str, int]]:
    counts: dict[str, int] = defaultdict(int)
    for i in report.issues:
        counts[f"{i.severity}:{i.code}"] += 1
    yield from sorted(counts.items())


def _check_chatter(b: ContentBundle, report: Report) -> None:
    """수다 줄기: id 중복, 없는 밤·인물, 조건 어휘, 본명 노출. 스크립트 전용 존재는 수다를 떨지 않는다."""
    _dupes("chatter", [(t.id, f"chatter:{t.id}") for t in b.chatter], report)
    nights = {n.id for a in b.acts.values() for n in a.all_nights}
    from app.game.recall import TOPICS as RECALL_TOPICS  # game이 content를 다시 불러오므로 늦게 가져온다

    names = [v for k, v in b.truth.real_names.items() if k != "player" and not v.startswith("{")]
    events = {e.id for a in b.acts.values() for e in a.events}
    for t in b.chatter:
        where = f"chatter:{t.id}"
        for n in set(t.nights) - nights:
            report.error("chatter_night", where, f"없는 밤: {n}")
        for npc in t.cast:
            ch = b.characters.get(npc)
            if ch is None or not ch.uses_llm:
                report.error("chatter_npc", where, f"수다를 떨 수 없는 인물: {npc}")
        for v in check_condition_vocab(t.when, where) if t.when else ():
            (report.error if v.status == "error" else report.warning)("vocab", where, f"조건 키 {v.key}")
        for ref in condition_refs(t.when, where, None) if t.when else ():
            if ref.kind == "event" and ref.value not in events:
                report.error("undefined_event", where, f"없는 이벤트: {ref.value}")
        if t.recalls is not None and t.recalls not in RECALL_TOPICS:
            report.error("chatter_recall", where, f"없는 얘깃거리: {t.recalls}")
        if t.answer and any(n in t.answer for n in names):
            report.error("chatter_real_name", where, f"본명이 들어 있다: {t.answer}")
        for ln in t.lines:
            if any(n in ln.text for n in names):
                report.error("chatter_real_name", where, f"본명이 들어 있다: {ln.text}")


def _check_leak_terms(b: ContentBundle, report: Report) -> None:
    fact_ids = {f.id for f in b.truth.facts}
    for fid, terms in b.leak_terms.terms.items():
        where = f"config/leak_terms.yaml:{fid}"
        if fid not in fact_ids:
            report.error("ref_missing", where, f"없는 사실: {fid}")
        for t in terms:
            if len(t.replace(" ", "")) < 2:
                report.error("leak_term_short", where, f"너무 짧은 낱말: {t!r}")
