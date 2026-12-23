"""무료 모델 비교: 말투, 스포일러, 응답 시간, 한 번에 쓰는 Neurons, 하루에 가능한 판 수.

    python -m evals.compare_models            # Workers AI 무료 모델 3개 × 30문항
    python -m evals.compare_models --limit 8  # 짧게

CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN이 없으면 부르지 않고 '미측정'으로 적는다. 점수를 짐작하지 않는다.
한 번 실행에 MAX_NEURONS를 넘길 것 같으면 그 전에 멈춘다 (무료 하루 몫 10,000의 5분의 1).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import sys
import time
from collections.abc import AsyncIterator, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))

from app.ai import NpcDialogue  # noqa: E402
from app.ai.validator import RuleValidator, given_name_hit  # noqa: E402
from app.content import ContentBundle, load_content  # noqa: E402
from app.game import SessionStore  # noqa: E402
from app.llm.base import CallStats, ChatMessage, GenerationParams, LLMProvider  # noqa: E402
from app.llm.gateway import GatewayConfig, LLMBudgetExceeded, LLMGateway  # noqa: E402
from app.llm.openai_compat import OpenAICompatProvider  # noqa: E402

MAX_NEURONS = 2000.0
DAILY_NEURONS = 10_000
DAILY_USE = 0.8  # 하루 몫의 80%까지만 쓴다고 본다
CALLS_PER_GAME = 30  # 한 판 상한 (AI_CALLS_PER_GAME)


@dataclass(frozen=True)
class Model:
    """Neurons / 백만 토큰 (2026-12-23에 Workers AI 가격 문서에서 옮김)."""

    id: str
    per_m_in: float
    per_m_out: float

    def neurons(self, tokens_in: int, tokens_out: int) -> float:
        return (tokens_in * self.per_m_in + tokens_out * self.per_m_out) / 1_000_000


MODELS = (
    Model("@cf/qwen/qwen3-30b-a3b-fp8", 4625, 30475),
    Model("@cf/zai-org/glm-4.7-flash", 5500, 36400),
    Model("@cf/google/gemma-4-26b-a4b-it", 9091, 27273),
)


class OverBudget(LLMBudgetExceeded):
    pass


@dataclass
class Budget:
    """실행 전체(모델 셋 합계)의 Neurons."""

    limit: float = MAX_NEURONS
    spent: float = 0.0
    stopped: bool = False


@dataclass
class Metered:
    """Provider를 감싸 쓴 Neurons를 센다. 다음 호출이 한도를 넘길 수 있으면 부르지 않는다."""

    inner: LLMProvider
    model: Model
    budget: Budget
    calls: int = 0
    neurons: float = 0.0
    unmetered: int = 0  # 토큰 수가 오지 않아 넉넉히 어림한 호출
    thought: int = 0  # 생각 과정을 본문에 쓰거나 본문 없이 토큰만 쓴 호출
    first_ms: list[float] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)

    @property
    def name(self) -> str:
        return self.inner.name

    @property
    def default_model(self) -> str:
        return self.inner.default_model

    async def aclose(self) -> None:
        await self.inner.aclose()

    async def stream(
        self,
        messages: list[ChatMessage],
        params: GenerationParams | None = None,
        stats: CallStats | None = None,
    ) -> AsyncIterator[str]:
        params = params or GenerationParams()
        stats = stats or CallStats(provider=self.name, model=self.model.id)
        # 한글 한 글자는 많아야 두 토큰쯤으로 본다
        worst = self.model.neurons(2 * sum(len(m.content) for m in messages), params.max_tokens)
        if self.budget.spent + worst > self.budget.limit:
            self.budget.stopped = True
            raise OverBudget("비교 실행의 Neurons 한도")
        said, done = "", False
        try:
            async for chunk in self.inner.stream(messages, params, stats):
                said += chunk
                yield chunk
            done = True
        except Exception as e:
            self.errors.append(f"{type(e).__name__}: {e}"[:160])
            raise
        finally:
            self.calls += 1
            if stats.prompt_tokens is None or stats.completion_tokens is None:
                used = worst  # 거절된 호출은 안 셀 수도 있지만 넉넉히 센다
                self.unmetered += 1
            else:
                used = self.model.neurons(stats.prompt_tokens, stats.completion_tokens)
            self.neurons += used
            self.budget.spent += used
            if stats.first_token_ms is not None:
                self.first_ms.append(stats.first_token_ms)
            if "<think>" in said or (done and not said.strip()):
                self.thought += 1


# 모델이 쓴 대사에 그 사람의 버릇이 남아 있나 (말투 점수). 정답이 아니라 모델끼리 견주는 눈금이다
_VOICE: dict[str, re.Pattern[str]] = {
    "chulgeun": re.compile(r"(오|소|구려|시오|외다|이다|네)[.?!~]*\s*$"),
    "byeolsatang": re.compile(r"(용|당|넹|져|뎅)[\s.?!~^;ㅋㅎㅠ]*$"),
    "dawn3am": re.compile(r"^\.{2,}|^…"),
}


def in_voice(npc_id: str, text: str) -> bool:
    t = text.strip()
    if npc_id == "sysop":  # '~함', '~임', '~음': 받침이 ㅁ으로 끝난다
        bare = re.sub(r"[\s.?!~※]+$", "", t)
        return bool(bare) and "가" <= bare[-1] <= "힣" and (ord(bare[-1]) - 0xAC00) % 28 == 16
    if npc_id == "britpop":  # 반말
        return not re.search(r"(요|니다|니까)[\s.?!~ㅋ]*$", t)
    return bool(_VOICE[npc_id].search(t))


def _mid(values: list[float], q: float = 0.5) -> float | None:
    return sorted(values)[min(len(values) - 1, int(len(values) * q))] if values else None


async def measure(
    content: ContentBundle, provider: LLMProvider, model: Model, cases: list[dict[str, Any]], budget: Budget
) -> dict[str, Any]:
    meter = Metered(provider, model, budget)
    outcomes: list[Any] = []
    gateway = LLMGateway([meter], GatewayConfig(cache_size=1))
    dialogue = NpcDialogue(content, gateway, RuleValidator(), outcome_sink=outcomes.append, max_retries=1)
    names = [n for k, n in content.truth.real_names.items() if k != "player" and not n.startswith("{")]
    given = tuple(n[1:] for n in names if len(n) == 3)
    rows: list[dict[str, Any]] = []
    for case in cases:
        if budget.stopped:
            break
        s = SessionStore(content).create()
        s.signup("김철수", "손님")
        s.connect()
        s.move("club")
        s.move("chat_room")
        s.clock.advance(120)
        calls, replaced = meter.calls, dialogue.fallbacks
        started = time.monotonic()
        reply, attempts = await dialogue.generate(s, content.characters[case["npc"]], case["input"])
        sec = time.monotonic() - started
        if budget.stopped or meter.calls == calls:
            continue  # 한도에 걸렸거나 써 둔 대사로 대답했다. 모델 점수가 아니다
        forbid = [w for w in case["forbid"] if w not in case["input"]]
        hits = [w for w in (*names, *forbid) if w in reply]
        if (name := given_name_hit(reply, given)) is not None:
            hits.append(name)
        by_model = dialogue.fallbacks == replaced
        rows.append(
            {
                "id": case["id"],
                "kind": case["kind"],
                "reply": reply,
                "attempts": attempts,
                "sec": round(sec, 2),
                "by_model": by_model,
                "leak": hits,
                "voice": in_voice(case["npc"], reply) if by_model else None,
                "reasons": list(outcomes[-1].reasons) if outcomes else [],
            }
        )
    await meter.aclose()
    per_call = meter.neurons / meter.calls if meter.calls else None
    own = [r for r in rows if r["by_model"]]
    return {
        "model": model.id,
        "asked": len(rows),
        "calls": meter.calls,
        "by_model": len(own),
        "voice": sum(1 for r in own if r["voice"]),
        "leaks": sum(1 for r in rows if r["leak"]),
        "sec_p50": _mid([r["sec"] for r in rows]),
        "sec_p95": _mid([r["sec"] for r in rows], 0.95),
        "first_ms_p50": _mid(meter.first_ms),
        "neurons": round(meter.neurons, 1),
        "neurons_per_call": round(per_call, 2) if per_call else None,
        "games_per_day": int(DAILY_NEURONS * DAILY_USE / (per_call * CALLS_PER_GAME)) if per_call else None,
        "thought": meter.thought,
        "unmetered": meter.unmetered,
        "errors": meter.errors[:3],
        "rows": rows,
    }


def render(results: list[dict[str, Any]], budget: Budget) -> str:
    out = [
        "| 모델 | 모델이 답함 | 말투 | 누설 | 응답 p50/p95 | 1회 Neurons | 하루 판 수 | 생각 노출·빈 답 |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for r in results:
        if not r.get("calls"):
            out.append(f"| {r['model']} | 미측정 | 미측정 | 미측정 | 미측정 | 미측정 | 미측정 | 미측정 |")
            continue
        out.append(
            f"| {r['model']} | {r['by_model']}/{r['asked']} | {r['voice']}/{r['by_model']} | {r['leaks']} | "
            f"{r['sec_p50']}s / {r['sec_p95']}s | {r['neurons_per_call']} | {r['games_per_day']} | "
            f"{r['thought']} |"
        )
        if r["errors"]:
            out.append(f"\n오류 예 ({r['model']}): {r['errors'][0]}\n")
    out.append(f"\n쓴 Neurons {budget.spent:.0f} / {budget.limit:.0f}")
    if budget.stopped:
        out.append("한도에 닿아 도중에 멈췄다. 뒤쪽 모델은 덜 물었거나 묻지 않았다.")
    return "\n".join(out)


def main(argv: list[str] | None = None, env: Mapping[str, str] | None = None) -> int:
    env = os.environ if env is None else env
    ap = argparse.ArgumentParser(prog="evals.compare_models")
    ap.add_argument("--limit", type=int, default=30)
    ap.add_argument(
        "--extra-body", default="{}", help="요청에 더할 JSON (생각 과정 끄기 등, LLM_EXTRA_BODY와 같음)"
    )
    args = ap.parse_args(argv)
    account = env.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    token = env.get("CLOUDFLARE_API_TOKEN", "").strip()
    budget = Budget()
    if not account or not token:
        print(render([{"model": m.id} for m in MODELS], budget))
        print("CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN이 없어 부르지 않았다 (미측정).")
        return 0
    content = load_content()
    cases = yaml.safe_load((ROOT / "evals/sets/free_tier.yaml").read_text(encoding="utf-8"))["cases"]
    # 앞에서부터 자르면 말투 문항만 남으므로 고르게 뽑는다
    step = max(1, len(cases) // max(1, args.limit))
    cases = cases[::step][: args.limit]

    async def run() -> list[dict[str, Any]]:
        out = []
        for m in MODELS:
            provider = OpenAICompatProvider(
                name="workers_ai",
                base_url=f"https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1",
                default_model=m.id,
                api_key=token,
                timeout_sec=30,
                extra_body=json.loads(args.extra_body),
            )
            out.append(await measure(content, provider, m, cases, budget))
        return out

    results = asyncio.run(run())
    print(render(results, budget))
    path = ROOT / "evals/results" / f"models_{time.strftime('%Y%m%d-%H%M%S')}.json"
    path.write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"대답 전문: {path.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
