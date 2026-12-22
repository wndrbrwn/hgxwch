"""llm_calls 테이블 (architecture 7. 관측).

모든 LLM 호출을 한 줄씩 남긴다: 작업 종류, Provider, 모델, 토큰, 지연, 비용, 캐시 여부, 오류.
플레이어 입력·NPC 대사 본문은 남기지 않는다 (개인정보 수집 안 함, architecture 8).
표준 라이브러리 sqlite3만 쓴다. DATABASE_URL이 없으면 기록하지 않는다.

보고서: `uv run python -m app.llm.calllog [--days N]`
"""

from __future__ import annotations

import argparse
import math
import os
import sqlite3
import sys
import threading
import time
from pathlib import Path
from typing import TYPE_CHECKING

from app.llm.gateway import CallRecord, utc_today

if TYPE_CHECKING:
    from app.ai.dialogue import ReplyOutcome

SCHEMA = """
CREATE TABLE IF NOT EXISTS llm_calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at REAL NOT NULL,              -- 유닉스 시각 (초)
    day TEXT NOT NULL,             -- UTC 날짜 YYYY-MM-DD (하루 비용 상한 기준)
    task TEXT NOT NULL,
    session_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    prompt_tokens INTEGER NOT NULL,
    completion_tokens INTEGER NOT NULL,
    cost_usd REAL NOT NULL,
    first_token_ms REAL,
    total_ms REAL,
    cached INTEGER NOT NULL,
    error TEXT
);
CREATE INDEX IF NOT EXISTS llm_calls_day ON llm_calls(day);
-- NPC 대사 한 번의 결과: 검증 거절 사유, 시도 수, 대체 대사 여부
CREATE TABLE IF NOT EXISTS npc_replies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at REAL NOT NULL,
    day TEXT NOT NULL,
    session_id TEXT NOT NULL,
    npc_id TEXT NOT NULL,
    attempts INTEGER NOT NULL,
    reasons TEXT NOT NULL,         -- 쉼표 구분, 시도 순서
    fallback INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS npc_replies_day ON npc_replies(day);
"""


def sqlite_path(database_url: str | None) -> Path | None:
    """sqlite:///./data/x.db → ./data/x.db, sqlite:////app/data/x.db → /app/data/x.db. 다른 DB는 None."""
    if not database_url or not database_url.startswith("sqlite:///"):
        return None
    return Path(database_url.removeprefix("sqlite:///"))


class CallLog:
    """llm_calls에 쓰고 읽는다. 게이트웨이 sink로 꽂는다."""

    def __init__(self, path: Path | str) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._lock = threading.Lock()
        with self._lock:
            self._db.executescript(SCHEMA)

    @classmethod
    def from_env(cls) -> CallLog | None:
        path = sqlite_path(os.environ.get("DATABASE_URL"))
        return cls(path) if path else None

    def __call__(self, r: CallRecord) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO llm_calls (at, day, task, session_id, provider, model, prompt_tokens,"
                " completion_tokens, cost_usd, first_token_ms, total_ms, cached, error)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    time.time(),
                    utc_today(),
                    r.task,
                    r.session_id,
                    r.provider,
                    r.model,
                    r.prompt_tokens,
                    r.completion_tokens,
                    r.cost_usd,
                    r.first_token_ms,
                    r.total_ms,
                    int(r.cached),
                    r.error,
                ),
            )

    def reply(self, o: ReplyOutcome) -> None:
        """NpcDialogue outcome_sink."""
        with self._lock:
            self._db.execute(
                "INSERT INTO npc_replies (at, day, session_id, npc_id, attempts, reasons, fallback)"
                " VALUES (?, ?, ?, ?, ?, ?, ?)",
                (
                    time.time(),
                    utc_today(),
                    o.session_id,
                    o.npc_id,
                    o.attempts,
                    ",".join(o.reasons),
                    int(o.fallback),
                ),
            )

    def reply_summary(self, since_day: str) -> dict[str, object]:
        """대사 수, 대체 대사 비율, 첫 시도 통과율, 평균 시도 수, 거절 사유 분포."""
        with self._lock:
            rows = self._db.execute(
                "SELECT attempts, reasons, fallback FROM npc_replies WHERE day >= ?", (since_day,)
            ).fetchall()
        reasons: dict[str, int] = {}
        for _, rs, _ in rows:
            for r in filter(None, str(rs).split(",")):
                reasons[r] = reasons.get(r, 0) + 1
        n = len(rows)
        return {
            "replies": n,
            "fallback_rate": round(sum(r[2] for r in rows) / n, 4) if n else None,
            "first_try_pass": round(sum(1 for r in rows if r[0] == 1 and not r[2]) / n, 4) if n else None,
            "mean_attempts": round(sum(r[0] for r in rows) / n, 2) if n else None,
            "reasons": dict(sorted(reasons.items(), key=lambda kv: -kv[1])),
        }

    def per_session_cost(self, since_day: str) -> tuple[int, float]:
        """(세션 수, 세션당 평균 비용). eval.md '세션당 비용' 추적용."""
        with self._lock:
            row = self._db.execute(
                "SELECT COUNT(DISTINCT session_id), COALESCE(SUM(cost_usd), 0) FROM llm_calls WHERE day >= ?",
                (since_day,),
            ).fetchone()
        n = int(row[0])
        return n, (float(row[1]) / n if n else 0.0)

    def spent_on(self, day: str) -> float:
        with self._lock:
            row = self._db.execute(
                "SELECT COALESCE(SUM(cost_usd), 0) FROM llm_calls WHERE day = ?", (day,)
            ).fetchone()
        return float(row[0])

    def summary(self, since_day: str) -> list[dict[str, object]]:
        """작업별 호출 수, 캐시·오류 비율, 지연 p50/p95, 비용, 세션 수."""
        with self._lock:
            rows = self._db.execute(
                "SELECT task, cached, error, first_token_ms, total_ms, cost_usd, session_id"
                " FROM llm_calls WHERE day >= ?",
                (since_day,),
            ).fetchall()
        by_task: dict[str, list[tuple[object, ...]]] = {}
        for row in rows:
            by_task.setdefault(str(row[0]), []).append(row)
        out: list[dict[str, object]] = []
        for task, rs in sorted(by_task.items()):
            live = [r for r in rs if not r[1]]
            ok = [r for r in live if r[2] is None]
            first = sorted(float(r[3]) for r in ok if r[3] is not None)
            total = sorted(float(r[4]) for r in ok if r[4] is not None)
            out.append(
                {
                    "task": task,
                    "calls": len(rs),
                    "cached": len(rs) - len(live),
                    "errors": len(live) - len(ok),
                    "first_token_p50_ms": _pct(first, 50),
                    "first_token_p95_ms": _pct(first, 95),
                    "total_p95_ms": _pct(total, 95),
                    "cost_usd": round(sum(float(r[5]) for r in rs), 6),
                    "sessions": len({r[6] for r in rs}),
                }
            )
        return out

    def close(self) -> None:
        with self._lock:
            self._db.close()


def _pct(values: list[float], p: int) -> float | None:
    if not values:
        return None
    i = min(len(values) - 1, max(0, math.ceil(p / 100 * len(values)) - 1))  # nearest-rank
    return round(values[i], 1)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="llm_calls 요약 (로컬 전용)")
    ap.add_argument("--db", help="SQLite 파일. 없으면 DATABASE_URL")
    ap.add_argument("--days", type=int, default=1, help="최근 며칠 (UTC, 오늘 포함)")
    args = ap.parse_args(argv)
    path = Path(args.db) if args.db else sqlite_path(os.environ.get("DATABASE_URL"))
    if path is None or not path.exists():
        print("기록 없음: DATABASE_URL(sqlite:///...) 또는 --db를 확인", file=sys.stderr)
        return 1
    from datetime import date, timedelta

    since = (date.fromisoformat(utc_today()) - timedelta(days=args.days - 1)).isoformat()
    log = CallLog(path)
    cols = [
        "task",
        "calls",
        "cached",
        "errors",
        "first_token_p50_ms",
        "first_token_p95_ms",
        "total_p95_ms",
        "cost_usd",
        "sessions",
    ]
    print("\t".join(cols))
    for row in log.summary(since):
        print("\t".join("-" if row[c] is None else str(row[c]) for c in cols))
    print(f"오늘(UTC) 비용: ${log.spent_on(utc_today()):.4f}")
    n, avg = log.per_session_cost(since)
    print(f"세션 {n}개, 세션당 평균 비용 ${avg:.4f}")
    rs = log.reply_summary(since)
    print(
        f"NPC 대사 {rs['replies']}개, 대체 대사 비율 {rs['fallback_rate']},"
        f" 첫 시도 통과 {rs['first_try_pass']}, 평균 시도 {rs['mean_attempts']}, 거절 사유 {rs['reasons']}"
    )
    log.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
