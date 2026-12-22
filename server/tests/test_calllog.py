"""llm_calls 기록 (architecture 7)."""

from __future__ import annotations

import asyncio
from pathlib import Path

from app.llm import ChatMessage, LLMUnavailable
from app.llm.calllog import CallLog, main, sqlite_path
from app.llm.factory import create_gateway
from app.llm.fake import FakeProvider
from app.llm.gateway import CallRecord, GatewayConfig, LLMGateway, utc_today
from app.llm.settings import LLMSettings

MSG = [ChatMessage(role="user", content="안녕")]


def _rec(task: str = "npc", **kw: object) -> CallRecord:
    base: dict[str, object] = dict(
        task=task,
        session_id="s1",
        provider="p",
        model="m",
        prompt_tokens=10,
        completion_tokens=5,
        cost_usd=0.01,
        total_ms=100.0,
        first_token_ms=50.0,
    )
    base.update(kw)
    return CallRecord(**base)  # type: ignore[arg-type]


def test_sqlite_path() -> None:
    assert sqlite_path("sqlite:///./data/x.db") == Path("./data/x.db")
    assert sqlite_path("sqlite:////app/data/x.db") == Path("/app/data/x.db")
    assert sqlite_path("postgres://x") is None
    assert sqlite_path(None) is None


def test_records_and_summary(tmp_path: Path) -> None:
    log = CallLog(tmp_path / "sub" / "calls.db")
    log(_rec())
    log(_rec(first_token_ms=150.0, session_id="s2"))
    log(_rec(cached=True, cost_usd=0.0, provider="cache"))
    log(_rec(error="LLMTimeout", cost_usd=0.0, total_ms=None, first_token_ms=None))
    log(_rec("classify", cost_usd=0.001))
    rows = {r["task"]: r for r in log.summary(utc_today())}
    npc = rows["npc"]
    assert (npc["calls"], npc["cached"], npc["errors"], npc["sessions"]) == (4, 1, 1, 2)
    assert npc["first_token_p50_ms"] == 50.0 and npc["first_token_p95_ms"] == 150.0
    assert abs(log.spent_on(utc_today()) - 0.021) < 1e-9
    assert log.summary("9999-01-01") == []
    n, avg = log.per_session_cost(utc_today())
    assert n == 2 and abs(avg - 0.0105) < 1e-9


def test_no_text_columns(tmp_path: Path) -> None:
    """대사·입력 본문은 남기지 않는다."""
    log = CallLog(tmp_path / "c.db")
    cols = {r[1] for r in log._db.execute("PRAGMA table_info(llm_calls)")}
    assert not cols & {"text", "prompt", "reply", "messages", "content"}


def test_gateway_writes_through_and_restores_spend(tmp_path: Path) -> None:
    db = tmp_path / "c.db"
    cfg = GatewayConfig(daily_cost_limit_usd=0.002, price_in_per_1k=1.0, price_out_per_1k=1.0)
    g = LLMGateway([FakeProvider([LLMUnavailable("x")]), FakeProvider(["응"])], cfg, sink=CallLog(db))
    asyncio.run(g.run("npc", "s", MSG))
    log = CallLog(db)
    assert [r["errors"] for r in log.summary(utc_today())] == [1]
    # 재시작: 오늘 쓴 비용을 이어받아 상한이 그대로다
    restarted = create_gateway(LLMSettings(provider="fake", daily_cost_limit_usd=0.002), call_log=log)
    assert restarted.spent_usd == log.spent_on(utc_today()) > 0


def test_report_cli(tmp_path: Path, capsys) -> None:  # type: ignore[no-untyped-def]
    db = tmp_path / "c.db"
    CallLog(db)(_rec())
    assert main(["--db", str(db)]) == 0
    out = capsys.readouterr().out
    assert "npc\t1\t0\t0" in out and "오늘(UTC) 비용" in out and "세션당 평균 비용 $0.0100" in out
    assert main(["--db", str(tmp_path / "none.db")]) == 1


def test_reply_outcomes(tmp_path: Path) -> None:
    from app.ai.dialogue import ReplyOutcome

    log = CallLog(tmp_path / "c.db")
    log.reply(ReplyOutcome("s", "britpop", 1, (), False))
    log.reply(ReplyOutcome("s", "britpop", 2, ("anachronism",), False))
    log.reply(ReplyOutcome("s", "sysop", 3, ("leak_term", "leak_term", "anachronism"), True))
    log.reply(ReplyOutcome("s", "sysop", 1, ("llm:LLMTimeout",), True))
    rs = log.reply_summary(utc_today())
    assert rs["replies"] == 4 and rs["fallback_rate"] == 0.5 and rs["first_try_pass"] == 0.25
    assert rs["reasons"] == {"anachronism": 2, "leak_term": 2, "llm:LLMTimeout": 1}
    cols = {r[1] for r in log._db.execute("PRAGMA table_info(npc_replies)")}
    assert not cols & {"text", "reply", "prompt"}
