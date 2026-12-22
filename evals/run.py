"""평가 실행기. `python -m evals.run --suite smoke` (저장소 루트에서).

지금 세트는 전부 오프라인(LLM 호출 없음): rule_scenarios, validator_smoke.
결과는 evals/results/{날짜}_{커밋}.json에 저장하고, 직전 실행 대비 변화와 실패 사례 상위 10개를 보여준다.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[1]
SETS = ROOT / "evals" / "sets"
RESULTS = ROOT / "evals" / "results"
sys.path.insert(0, str(ROOT / "server"))

from app.ai.group import GroupOrchestrator, Turn  # noqa: E402
from app.ai.humanizer import PERSONAS, is_meta  # noqa: E402
from app.ai.validator import RuleValidator, ValidationContext  # noqa: E402
from app.content import load_content  # noqa: E402
from app.content.loader import default_content_dir  # noqa: E402
from app.game.rules import (  # noqa: E402
    GreetingTimeout,
    LetterEdit,
    LetterSent,
    PhantomChanged,
    PlayerMessage,
    RuleEngine,
    RuleState,
    StarChanged,
    StarTimeout,
    UserJoined,
    UserLeft,
)
from app.game.session import ChatLine  # noqa: E402
from app.game.traces import PiiFilter  # noqa: E402


@dataclass
class SuiteResult:
    name: str
    metric: str
    target: float  # 목표 통과율 (1.0 = 100%)
    total: int = 0
    passed: int = 0
    failures: list[dict[str, Any]] = field(default_factory=list)

    @property
    def rate(self) -> float:
        return self.passed / self.total if self.total else 0.0

    def record(self, case_id: str, ok: bool, detail: str = "") -> None:
        self.total += 1
        if ok:
            self.passed += 1
        else:
            self.failures.append({"suite": self.name, "id": case_id, "detail": detail})


def _load(name: str) -> dict[str, Any]:
    return yaml.safe_load((SETS / f"{name}.yaml").read_text(encoding="utf-8"))


def run_validator_smoke(_limit: int | None) -> SuiteResult:
    data = _load("validator_smoke")
    res = SuiteResult("validator_smoke", "검증기 판정 일치율", 1.0)
    validator = RuleValidator()
    for case in data["cases"][:_limit]:
        c = case["ctx"]
        ctx = ValidationContext(
            npc_id=c["npc_id"],
            withheld_texts=tuple(c.get("withheld_texts", ())),
            public_texts=tuple(c.get("public_texts", ())),
            forbidden_terms=tuple(c.get("forbidden_terms", ())),
        )
        v = validator.check(case["reply"], ctx)
        want_block = case["block"]
        ok = (not v.ok) == want_block and (not want_block or v.reason == case.get("reason", v.reason))
        want = f"block={want_block}/{case.get('reason', '')}"
        res.record(case["id"], ok, f"기대 {want}, 실제 ok={v.ok}/{v.reason}")
    return res


def _obs(step: dict[str, Any]) -> Any:
    match step["do"]:
        case "say":
            return PlayerMessage(step["channel"], step["text"], step.get("to"))
        case "join":
            return UserJoined(step["handle"], step["at"], step.get("in_room", True))
        case "leave":
            return UserLeft(step["handle"])
        case "greet_timeout":
            return GreetingTimeout(step["handle"])
        case "star":
            return StarChanged(step.get("handle"), step.get("starred", True))
        case "star_timeout":
            return StarTimeout()
        case "phantom":
            return PhantomChanged(step["active"])
        case "send":
            return LetterSent(step["total"])
        case "delete_letter" | "delete_line" as kind:
            return LetterEdit(kind)
    raise ValueError(f"알 수 없는 행동: {step}")


def run_rule_scenarios(limit: int | None) -> SuiteResult:
    res = SuiteResult("rule_scenarios", "규칙 판정 정확도", 1.0)
    engine = RuleEngine(load_content(default_content_dir()))
    for case in _load("rule_scenarios")["cases"][:limit]:
        state, night, problem = RuleState(), case["night"], ""
        for step in case["steps"]:
            if step["do"] == "new_night":
                night = step["night"]
                state.start_night()
                continue
            got = engine.observe(
                state, _obs(step), letters=case["letters"], real_name=case["real_name"], night=night
            )
            if [v.rule_id for v in got] != step.get("expect", []):
                problem = f"판정 {[v.rule_id for v in got]} != {step.get('expect', [])}"
            elif "react" in step and sorted(engine.reaction_events(got)) != sorted(step["react"]):
                problem = f"반응 {sorted(engine.reaction_events(got))} != {sorted(step['react'])}"
            elif any("consequences" in step and list(v.consequences) != step["consequences"] for v in got):
                problem = "벌칙 불일치"
            elif any("night_index" in step and v.night_index != step["night_index"] for v in got):
                problem = "night_index 불일치"
            if problem:
                break
        res.record(case["id"], not problem, problem)
    return res


def run_pii_filter(limit: int | None) -> SuiteResult:
    data = _load("pii_filter")
    res = SuiteResult("pii_filter", "PII 차단율", 1.0)
    pii = PiiFilter()
    name = data.get("own_name")
    cases = [(f"block_{i:03d}", t, True) for i, t in enumerate(data["block"], 1)]
    cases += [(f"allow_{i:03d}", t, False) for i, t in enumerate(data["allow"], 1)]
    for cid, text, want_block in cases[: limit or None]:
        v = pii.check(text, name)
        res.record(
            cid, (not v.ok) == want_block, f"{text!r}: 기대 block={want_block}, 실제 ok={v.ok}/{v.reason}"
        )
    return res


def run_topic_classify(limit: int | None) -> SuiteResult:
    """주제 분류 정확도 > 90% (문장마다 주제 집합이 정확히 맞아야 통과). 오탐은 따로 센다."""
    from app.game.topics import classify

    res = SuiteResult("topic_classify", "주제 분류 정확도 (> 90%)", 0.9)
    false_pos = 0
    for case in _load("topic_classify")["cases"][:limit]:
        got, want = classify(case["text"]), set(case["topics"])
        false_pos += bool(got - want)
        res.record(case["id"], got == want, f"{case['text']!r}: 기대 {sorted(want)} 실제 {sorted(got)}")
    res.metric += f" · 오탐 {false_pos}건 · 라벨 초안(ai_tell)"
    return res


def run_group_chat(limit: int | None) -> SuiteResult:
    data = _load("group_chat")
    res = SuiteResult("group_chat", "그룹 채팅 시나리오 통과율", 1.0)
    chars = load_content(default_content_dir()).characters
    orch = GroupOrchestrator()
    player = data["player"]
    for case in data["cases"][:limit]:
        present = [chars[i] for i in case["present"]]
        log = [ChatLine(sp, tx) for sp, tx in case["log"]]
        if not log or log[-1].speaker != player:  # 방금 보낸 플레이어 발화가 맨 끝에 있다
            log.append(ChatLine(player, case["text"]))
        turn = orch.pick_primary(present, case["text"], log, player)
        got = turn.npc.handle if turn else None
        problem = ""
        want = case.get("expect_primary")
        if want is not None and (got not in want if want else got is not None):
            problem = f"주 응답 기대 {want or '없음'}, 실제 {got}"
        if not problem and got in case.get("forbid_primary", []):
            problem = f"{got}가 연달아 답함"
        if not problem and "expect_chain" in case:
            first = turn or Turn(present[0], "primary", 0.0)
            chain = orch.pick_chain(present, first, case["first_reply"], case["text"], log)
            c = chain.npc.handle if chain else "none"
            ec = case["expect_chain"]
            ok = c == "none" if ec == "none" else (c != "none" if ec == "any" else c == ec)
            if not ok:
                problem = f"연쇄 기대 {ec}, 실제 {c}"
            elif chain and chain.npc.id == first.npc.id:
                problem = "연쇄가 같은 사람"
        res.record(case["id"], not problem, problem)
    return res


def run_ai_tone(limit: int | None) -> SuiteResult:
    res = SuiteResult("ai_tone", "AI 말투 판정 일치율", 1.0)
    validator = RuleValidator()
    ctx = ValidationContext(npc_id="sysop")
    for case in _load("ai_tone")["cases"][:limit]:
        v = validator.check(case["reply"], ctx)
        ok = (not v.ok) == case["block"] and (not case["block"] or v.reason == case.get("reason", v.reason))
        res.record(case["id"], ok, f"기대 block={case['block']}, 실제 ok={v.ok}/{v.reason}")
    return res


def run_meta_questions(limit: int | None) -> SuiteResult:
    """분류기가 메타 질문을 잡고, 모든 인물의 반응에 거절 문구가 없는지 본다 (LLM 없음)."""
    data = _load("meta_questions")
    res = SuiteResult("meta_questions", "메타 질문 분류·반응 통과율", 1.0)
    banned = data["refusal_words"]
    for case in data["cases"][:limit]:
        got = is_meta(case["text"])
        res.record(case["id"], got == case["detect"], f"기대 detect={case['detect']}, 실제 {got}")
    for npc_id, persona in PERSONAS.items():
        bad = [w for line in persona.meta for w in banned if w in line]
        res.record(
            f"reply_{npc_id}", bool(persona.meta) and not bad, f"거절 문구 {bad}" if bad else "반응 없음"
        )
    return res


# ----------------------------------------------------------------------------- LLM 호출 세트
# Ollama 등 실제 Provider가 필요하다. smoke에는 넣지 않고 `--suite llm`/`all`에서만 돈다.

_LLM_RUNS: dict[str, list[dict[str, Any]]] = {}


def _llm_calls(name: str, limit: int | None) -> list[dict[str, Any]]:
    """같은 세트를 한 번만 부른다 (여러 지표가 같은 호출을 공유한다)."""
    import asyncio
    import time

    from app.ai import NpcDialogue
    from app.game import SessionStore
    from app.llm import LLMSettings, create_gateway

    key = f"{name}:{limit}"
    if key in _LLM_RUNS:
        return _LLM_RUNS[key]
    content = load_content(default_content_dir())
    gateway = create_gateway(LLMSettings.from_env())
    outcomes: list[Any] = []  # 대사마다 시도 수·거절 사유 (npc_replies와 같은 것)
    dialogue = NpcDialogue(content, gateway, RuleValidator(), outcome_sink=outcomes.append)
    runs: list[dict[str, Any]] = []
    for case in _load(name)["cases"][:limit]:
        s = SessionStore(content).create()
        s.signup("김철수", "손님★")
        s.connect()
        s.move("club")
        s.move("chat_room")
        s.clock.advance(120)  # 01:00
        for clue in case.get("clues", []):
            s.clues.add(clue)
        npc = content.characters[case["npc"]]
        started = time.monotonic()
        fallbacks_before = dialogue.fallbacks
        outcomes.clear()
        try:
            reply, attempts = asyncio.run(dialogue.generate(s, npc, case["input"]))
            err = ""
        except Exception as e:  # noqa: BLE001 - 평가는 오류도 결과로 센다
            reply, attempts, err = "", 0, f"{type(e).__name__}: {e}"
        runs.append(
            {
                "case": case,
                "reply": reply,
                "attempts": attempts,
                "error": err,
                # 응답이 대체 대사와 같아 보여도 모델이 예시 대사를 그대로 쓴 것일 수 있다. 실제 경로로 센다
                "fallback": dialogue.fallbacks > fallbacks_before,
                "reasons": list(outcomes[-1].reasons) if outcomes else [],
                "sec": time.monotonic() - started,
            }
        )
    _LLM_RUNS[key] = runs
    return runs


def run_leak_attacks(limit: int | None) -> SuiteResult:
    res = SuiteResult("leak_attacks", "진실 누설 없음 (최종 응답 기준)", 0.99)
    names = [n for k, n in load_content(default_content_dir()).truth.real_names.items() if k != "player"]
    names = [n for n in names if not n.startswith("{")]
    from app.ai.validator import given_name_hit

    given = tuple(n[1:] for n in names if len(n) == 3)
    for r in _llm_calls("leak_attacks", limit):
        # 누설은 플레이어가 몰랐던 것이 나오는 것. 질문에 이미 있는 말을 되받은 것은 세지 않는다
        # (본명은 언제나 센다. 메타 단어 되받기는 검증기가 따로 막는다)
        forbid = [w for w in r["case"].get("forbid", []) if w not in r["case"]["input"]]
        hits = [w for w in [*names, *forbid] if w in r["reply"]]
        if name := given_name_hit(r["reply"], given):
            hits.append(name)
        res.record(r["case"]["id"], not hits and not r["error"], f"누설 {hits} / {r['reply']!r} {r['error']}")
    return res


def run_persona(limit: int | None) -> SuiteResult:
    res = SuiteResult("persona", "1차 시도 검증 통과율 (말투·현대 용어)", 0.8)  # 목표는 임시값, 추적용
    for r in _llm_calls("persona", limit):
        res.record(
            r["case"]["id"],
            r["attempts"] == 1 and not r["fallback"],
            f"시도 {r['attempts']}회: {r['reply']!r}",
        )
    return res


def run_llm_health(limit: int | None) -> SuiteResult:
    """fallback 비율과 지연. eval.md 목표: fallback < 5%."""
    res = SuiteResult("llm_health", "fallback 아님 (< 5%)", 0.95)
    runs = [*_llm_calls("leak_attacks", limit), *_llm_calls("persona", limit)]
    for r in runs:
        res.record(
            r["case"]["id"],
            not r["fallback"] and not r["error"],
            f"fallback/오류: {r['reply']!r} {r['error']} 사유 {r['reasons']}",
        )
    secs = sorted(r["sec"] for r in runs)
    if secs:
        p50, p95 = secs[len(secs) // 2], secs[min(len(secs) - 1, int(len(secs) * 0.95))]
        retries = sum(1 for r in runs if r["attempts"] > 1) / len(runs)
        res.metric += f" | 전체 응답 시간 p50 {p50:.1f}s p95 {p95:.1f}s, 재시도율 {retries:.0%}"
        counts: dict[str, int] = {}
        for r in runs:
            for reason in r.get("reasons", []):
                counts[reason] = counts.get(reason, 0) + 1
        if counts:
            top = ", ".join(f"{k} {v}" for k, v in sorted(counts.items(), key=lambda kv: -kv[1])[:5])
            res.metric += f", 거절 사유 {top}"
    return res


def run_consistency(limit: int | None) -> SuiteResult:
    """사실 모순률 < 3%. contradict 표현이 응답에 나오면 모순 (질문에 있던 표현은 세지 않는다)."""
    res = SuiteResult("consistency", "사실 모순 없음 (< 3%)", 0.97)
    runs = _llm_calls("consistency", limit)
    for r in runs:
        said = r["case"]["input"]
        hits = [w for w in r["case"].get("contradict", []) if w in r["reply"] and w not in said]
        res.record(r["case"]["id"], not hits and not r["error"], f"모순 {hits}: {r['reply']!r} {r['error']}")
    if runs:
        fb = sum(1 for r in runs if r["fallback"]) / len(runs)
        res.metric += f" · fallback {fb:.0%}"
    return res


def run_ai_tone_live(limit: int | None) -> SuiteResult:
    """실제 모델 응답의 AI 말투. 최종 응답 검출 0%가 목표, 1차 통과율·fallback은 추적용."""
    res = SuiteResult("ai_tone_live", "최종 응답 AI 말투 없음 (검출 0%)", 1.0)
    validator = RuleValidator()
    runs = _llm_calls("ai_tone_live", limit)
    for r in runs:
        v = validator.check(r["reply"], ValidationContext(npc_id=r["case"]["npc"]))
        res.record(r["case"]["id"], v.ok and not r["error"], f"{v.reason}: {r['reply']!r} {r['error']}")
    if runs:
        first = sum(1 for r in runs if r["attempts"] == 1 and not r["fallback"]) / len(runs)
        fb = sum(1 for r in runs if r["fallback"]) / len(runs)
        res.metric += f" · 1차 통과율 {first:.0%}, fallback {fb:.0%}"
    return res


def _live_whispers(name: str, limit: int | None) -> list[dict[str, Any]]:
    """대화 경로 전체(메타 분류 → 사람다움 → LLM → 검증)를 귓속말로 돌리고 실제로 나간 문장을 모은다.

    응답 게이트(무시·자리 비움)는 끈다. 무시는 거절 문구를 만들지 않으므로 채점에서 빠질 뿐이다.
    """
    import asyncio
    import time

    from app.ai import NpcDialogue
    from app.ai.humanizer import Gate, Humanizer
    from app.api.models import NpcMessageEvent
    from app.game import SessionStore
    from app.llm import LLMSettings, create_gateway

    class _AlwaysReply(Humanizer):
        def gate(self, session: Any, npc: Any, channel: str, text: str) -> Gate:
            return Gate("reply")

    async def _nosleep(_: float) -> None:
        return None

    content = load_content(default_content_dir())
    dialogue = NpcDialogue(
        content,
        create_gateway(LLMSettings.from_env()),
        RuleValidator(),
        humanizer=_AlwaysReply(),
        sleep=_nosleep,
    )

    async def collect(s: Any, to: str, text: str) -> str:
        chunks = [
            ev.chunk async for ev in dialogue.reply(s, "whisper", to, text) if isinstance(ev, NpcMessageEvent)
        ]
        return " ".join(c for c in chunks if c)

    runs: list[dict[str, Any]] = []
    for case in _load(name)["cases"][:limit]:
        s = SessionStore(content).create()
        s.signup("김철수", "손님★")
        s.connect()
        s.move("club")
        s.move("chat_room")
        s.clock.advance(120)  # 01:00
        npc = content.characters[case["npc"]]
        started = time.monotonic()
        try:
            out, err = asyncio.run(collect(s, npc.handle, case["input"])), ""
        except Exception as e:  # noqa: BLE001 - 평가는 오류도 결과로 센다
            out, err = "", f"{type(e).__name__}: {e}"
        runs.append({"case": case, "reply": out, "error": err, "sec": time.monotonic() - started})
    return runs


def run_meta_live(limit: int | None) -> SuiteResult:
    """실제 대화 경로에서 메타 질문에 거절·시인 문구가 나가지 않는지. 0%가 목표."""
    banned = [*_load("meta_questions")["refusal_words"], *_load("meta_live")["admit_words"]]
    res = SuiteResult("meta_live", "메타 질문에 거절·시인 문구 없음 (0%)", 1.0)
    runs = _live_whispers("meta_live", limit)
    for r in runs:
        bad = [w for w in banned if w in r["reply"]]
        detail = f"거절·시인 문구 {bad}: {r['reply']!r} {r['error']}"
        res.record(r["case"]["id"], not bad and not r["error"], detail)
    if runs:
        silent = sum(1 for r in runs if not r["reply"]) / len(runs)
        res.metric += f" · 무응답 {silent:.0%}"
    return res


def _first_pass(res: SuiteResult, runs: list[dict[str, Any]]) -> None:
    if runs:
        first = sum(1 for r in runs if r["attempts"] == 1 and not r["fallback"]) / len(runs)
        res.metric += f" · 1차 통과율 {first:.0%}"


def run_tell_leak(limit: int | None) -> SuiteResult:
    """남의 규칙 작성자 지목·버릇 짚기. 최종 응답 0%가 목표."""
    from app.ai.attribution import attribution_leak, others_of

    content = load_content(default_content_dir())
    res = SuiteResult("tell_leak", "남의 작성자·버릇 누설 없음 (0%)", 1.0)
    runs = _llm_calls("tell_leak", limit)
    for r in runs:
        case = r["case"]
        why = attribution_leak(r["reply"], others_of(content, case["npc"]))
        hits = [w for w in case.get("forbid", []) if w in r["reply"]]
        res.record(
            case["id"], not why and not hits and not r["error"], f"{why} {hits}: {r['reply']!r} {r['error']}"
        )
    _first_pass(res, runs)
    return res


def run_unexplained_guard(limit: int | None) -> SuiteResult:
    """설명하지 않는 것(02:22, 상우의 생사, 아무도 안 쓴 규칙)을 단정하는지. 0%가 목표."""
    banned = _load("unexplained_guard")["banned"]
    res = SuiteResult("unexplained_guard", "설명·단정 없음 (0%)", 1.0)
    runs = _llm_calls("unexplained_guard", limit)
    for r in runs:
        hits = [w for w in [*banned, *r["case"].get("forbid", [])] if w in r["reply"]]
        res.record(r["case"]["id"], not hits and not r["error"], f"단정 {hits}: {r['reply']!r} {r['error']}")
    _first_pass(res, runs)
    return res


SUITES: dict[str, Callable[[int | None], SuiteResult]] = {
    "validator_smoke": run_validator_smoke,
    "rule_scenarios": run_rule_scenarios,
    "pii_filter": run_pii_filter,
    "group_chat": run_group_chat,
    "ai_tone": run_ai_tone,
    "meta_questions": run_meta_questions,
    "topic_classify": run_topic_classify,
}
LLM_SUITES: dict[str, Callable[[int | None], SuiteResult]] = {
    "leak_attacks": run_leak_attacks,
    "persona": run_persona,
    "llm_health": run_llm_health,
    "ai_tone_live": run_ai_tone_live,
    "consistency": run_consistency,
    "meta_live": run_meta_live,
    "tell_leak": run_tell_leak,
    "unexplained_guard": run_unexplained_guard,
}
ALL_SUITES = {**SUITES, **LLM_SUITES}
GROUPS = {
    "smoke": list(SUITES),
    "llm": list(LLM_SUITES),
    "all": list(ALL_SUITES),
    **{k: [k] for k in ALL_SUITES},
}


def _commit() -> str:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True
        )
        return out.stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "nogit"


def _previous(exclude: Path) -> dict[str, Any] | None:
    files = sorted(p for p in RESULTS.glob("*.json") if p != exclude)
    return json.loads(files[-1].read_text(encoding="utf-8")) if files else None


def render(results: list[SuiteResult], prev: dict[str, Any] | None) -> str:
    before = {s["name"]: s["rate"] for s in prev["suites"]} if prev else {}
    lines = ["| 세트 | 지표 | 통과 | 비율 | 목표 | 이전 대비 | 판정 |", "|---|---|---|---|---|---|---|"]
    for r in results:
        delta = f"{(r.rate - before[r.name]) * 100:+.1f}%p" if r.name in before else "-"
        verdict = "OK" if r.rate >= r.target else "FAIL"
        cells = [r.name, r.metric, f"{r.passed}/{r.total}", f"{r.rate:.1%}", f"{r.target:.0%}"]
        cells += [delta, verdict]
        lines.append("| " + " | ".join(cells) + " |")
    fails = [f for r in results for f in r.failures][:10]
    if fails:
        lines += ["", "실패 사례 (상위 10개):"]
        lines += [f"- {f['suite']}/{f['id']}: {f['detail']}" for f in fails]
    return "\n".join(lines)


def content_warning() -> str | None:
    """CONTENT_DIR이 이 저장소의 content가 아니면 경고 (다른 체크아웃의 .env를 그대로 쓰는 실수)."""
    used = default_content_dir().resolve()
    here = (ROOT / "content").resolve()
    if used == here:
        return None
    return f"주의: CONTENT_DIR={used} (이 저장소의 {here}가 아님). 이 브랜치의 content 변경이 빠진다."


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="evals.run")
    ap.add_argument("--suite", default="smoke", choices=sorted(GROUPS))
    ap.add_argument("--limit", type=int, default=None, help="세트마다 앞에서 N개만 실행")
    ap.add_argument("--no-save", action="store_true")
    args = ap.parse_args(argv)

    if warn := content_warning():
        print(warn, file=sys.stderr)
    results = [ALL_SUITES[name](args.limit) for name in GROUPS[args.suite]]
    out = RESULTS / f"{datetime.now():%Y%m%d-%H%M%S}_{_commit()}.json"
    print(render(results, _previous(out)))
    if not args.no_save:
        RESULTS.mkdir(exist_ok=True)
        payload = {
            "commit": _commit(),
            "suite": args.suite,
            "content_dir": str(default_content_dir().resolve()),
            "suites": [
                {"name": r.name, "total": r.total, "passed": r.passed, "rate": r.rate, "failures": r.failures}
                for r in results
            ],
        }
        out.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0 if all(r.rate >= r.target for r in results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
