"""조건·효과·연출 단계의 어휘와 참조 추출.

- DOCUMENTED_*: content/README.md '조건·효과 문법 요약'에 적힌 키
- EXTENDED_*: content에 새로 쓰였지만 README에는 아직 없는 키. 허용하되 경고로 보고한다
  (README에 올리면 DOCUMENTED로 옮긴다. 2026-12-22 그때까지 쓰인 키는 전부 README에 올림)
- 둘 다 아닌 키는 오타로 보고 오류
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any

# ----------------------------------------------------------------------------- 조건

DOCUMENTED_CONDITIONS = frozenset(
    {
        "all", "any", "not", "clue", "flag", "trust_gte", "trust_lte", "time_gte", "time_lte",
        "act_gte", "topic_asked", "topic_said", "event_done", "read_post", "view_page",
        "rule_violated", "rule_note_author", "counter_gte", "told",
        # 트리거: '이 일이 일어났을 때' (on)와 그 매개변수, 앞 이벤트 (after)
        "on", "after", "command", "action", "target", "region", "value", "rules", "month",
        # 그 밖의 판정 (연출 결과, 엔딩, 단서)
        "messages_sent_gte", "player_sent", "not_violated", "player_left_room_before",
        "entity_online", "rule_note_mark_unknown", "violations_total_gte", "choice",
        "rule_note_perfect",
        # 할 일 종이 (config/memo.yaml)
        "seen", "notes_gte", "accused_gte", "handle_starred",
    }
)  # fmt: skip
DOCUMENTED_CONDITION_PREFIXES = ("letters_sent_",)

# content에 새로 쓰였지만 README에는 아직 없는 키. 허용하되 경고한다 (README에 올리면 위로 옮긴다)
EXTENDED_CONDITIONS: frozenset[str] = frozenset()

# ----------------------------------------------------------------------------- 효과

DOCUMENTED_EFFECTS = frozenset(
    {
        "unlock_clue", "set_flag", "trust", "give_letter", "trigger", "schedule", "unlock_area",
        "set_npc_mode", "set_star", "set_scene", "system_msg", "audio_duck", "audio_release", "fx_ramp",
        "mirror_typing", "input_prefill",
        "start_countdown", "set_counter", "count", "compute", "unlock_action", "advance_clock_to",
    }
)  # fmt: skip

EXTENDED_EFFECTS: frozenset[str] = frozenset()

# ----------------------------------------------------------------------------- 연출 단계 (sequence/after)
# 클라이언트 연출 지시. README 문법 대상이 아니므로 경고하지 않지만 오타는 막는다.

STEP_KEYS = frozenset(
    {
        "system_msg", "npc_scripted", "audio_duck", "audio_release", "fx_ramp", "mirror_typing",
        "wait_player", "delay_sec", "if", "then", "else", "schedule", "sfx", "offscreen_voice",
        "chance", "screen", "advance_clock", "note_from", "play_audio", "monologue",
        "group_chat_hint", "unlock_clue", "set_flag", "room_count_display", "input_prefill",
        "echo_player_message", "no_npc_reaction", "vhs_still", "narration", "screen_insert",
        "list_reveal", "text_insert", "slow_turn", "lights_off", "laptop_clock", "laptop_screen",
        "echo_deleted_sentences", "monitor_echo", "choice", "room_vhs_focus", "trigger",
    }
)  # fmt: skip


@dataclass(frozen=True)
class Ref:
    """content 안의 참조 하나. kind는 clue, event, flag, npc, rule, topic 등."""

    kind: str
    value: str
    where: str
    # topic 참조의 경우 어느 막 기준인지 (None이면 전체 막)
    scope: str | None = None


@dataclass(frozen=True)
class Def:
    """정의 하나 (flag 설정, 단서 해금 등 '만드는 쪽')."""

    kind: str
    value: str
    where: str


@dataclass(frozen=True)
class VocabIssue:
    severity: str  # "error" | "warning"
    key: str
    where: str
    kind: str  # "condition" | "effect" | "step"


# ----------------------------------------------------------------------------- 어휘 검사


def _condition_key_status(key: str) -> str:
    if key in DOCUMENTED_CONDITIONS or key.startswith(DOCUMENTED_CONDITION_PREFIXES):
        return "ok"
    if key in EXTENDED_CONDITIONS:
        return "warning"
    return "error"


def check_condition_vocab(cond: dict[str, Any], where: str) -> Iterator[VocabIssue]:
    for key, value in cond.items():
        status = _condition_key_status(key)
        if status != "ok":
            yield VocabIssue(status, key, where, "condition")
        if key in ("all", "any"):
            for i, item in enumerate(value):
                yield from check_condition_vocab(item, f"{where}.{key}[{i}]")
        elif key == "not":
            yield from check_condition_vocab(value, f"{where}.not")


def check_effect_vocab(effect: dict[str, Any], where: str) -> Iterator[VocabIssue]:
    for key in effect:
        if key in DOCUMENTED_EFFECTS:
            continue
        yield VocabIssue("warning" if key in EXTENDED_EFFECTS else "error", key, where, "effect")


def check_step_vocab(step: dict[str, Any], where: str) -> Iterator[VocabIssue]:
    for key in step:
        if key not in STEP_KEYS:
            yield VocabIssue("error", key, where, "step")
    if "if" in step:
        for branch in ("then", "else"):
            for i, sub in enumerate(step.get(branch, []) or []):
                yield from check_step_vocab(sub, f"{where}.{branch}[{i}]")
    if "chance" in step:
        for i, sub in enumerate(step["chance"].get("then", []) or []):
            yield from check_step_vocab(sub, f"{where}.chance.then[{i}]")


# ----------------------------------------------------------------------------- 참조 추출


def _as_list(v: Any) -> list[Any]:
    return v if isinstance(v, list) else [v]


def condition_refs(cond: dict[str, Any], where: str, scope: str | None) -> Iterator[Ref]:
    """조건에서 참조를 꺼낸다."""
    for key, v in cond.items():
        w = f"{where}.{key}"
        match key:
            case "all" | "any":
                for i, item in enumerate(v):
                    yield from condition_refs(item, f"{where}.{key}[{i}]", scope)
            case "not":
                yield from condition_refs(v, w, scope)
            case "clue":
                yield Ref("clue", v, w)
            case "flag":
                yield Ref("flag", v, w)
            case "trust_gte" | "trust_lte":
                if isinstance(v, dict):
                    yield Ref("npc", v["npc"], w)
            case "topic_asked":
                if v.get("npc") != "any":
                    yield Ref("npc", v["npc"], w)
                yield Ref("topic", v["topic"], w, scope)
            case "topic_said":
                yield Ref("npc", v["to"], w)
                yield Ref("topic", v["topic"], w, scope)
            case "event_done" | "after":
                yield Ref("event", v, w)
            case "read_post":
                yield Ref("post", v, w)
            case "told":
                yield Ref("npc", v["npc"], w)
                yield Ref("recall", v["topic"], w)
            case "rule_violated" | "not_violated":
                yield Ref("rule", v, w)
            case "rules":
                for r in _as_list(v):
                    yield Ref("rule", r, w)
            case "rule_note_author":
                yield Ref("rule", v["rule"], w)
                yield Ref("npc", v["author"], w)
            case "rule_note_mark_unknown":
                for r in _as_list(v):
                    yield Ref("rule", r, w)
            case "choice":
                yield Ref("choice", v, w)
            case "violations_total_gte" if isinstance(v, str):
                yield Ref("config", v, w)
            case _:
                pass


def effect_refs(effect: dict[str, Any], where: str) -> Iterator[Ref | Def]:
    """효과(또는 효과를 겸하는 연출 단계)에서 참조와 정의를 꺼낸다."""
    for key, v in effect.items():
        w = f"{where}.{key}"
        match key:
            case "unlock_clue":
                yield Ref("clue", v, w)
                yield Def("clue_unlock", v, w)
            case "set_flag":
                yield Def("flag", v, w)
            case "trust":
                yield Ref("npc", v["npc"], w)
            case "give_letter":
                yield Ref("version", v, w)
            case "trigger":
                yield Ref("event", v, w)
            case "schedule":
                yield Ref("event", v["event"], w)
            case "set_star":
                yield Ref("npc", v, w)
            case "set_npc_mode":
                yield Ref("npc", v["npc"], w)
            case "set_scene":
                yield Ref("scene", v, w)
            case "unlock_area":
                yield Def("area", v, w)
            case "npc_scripted" | "note_from":
                yield Ref("npc", v["npc"], w)
            case "wait_player" if isinstance(v, dict) and "seconds_from" in v:
                yield Ref("config", v["seconds_from"], w)
            case "if":
                yield from condition_refs(v, w, None)
            case "then" | "else":
                for i, sub in enumerate(v or []):
                    yield from effect_refs(sub, f"{w}[{i}]")
            case "chance":
                for i, sub in enumerate(v.get("then", []) or []):
                    yield from effect_refs(sub, f"{w}.then[{i}]")
            case "choice":
                for opt in v.get("options", []):
                    yield Def("choice", opt["id"], w)
                    if "requires" in opt:
                        yield from condition_refs(opt["requires"], f"{w}.{opt['id']}.requires", None)
            case _:
                pass
