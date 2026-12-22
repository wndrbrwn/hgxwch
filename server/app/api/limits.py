"""IP별 요청 제한 (architecture 8. 보안).

공개 서버에서 한 출처가 세션을 마구 만들거나 LLM 호출을 쏟아내지 못하게 한다.
세션은 메모리에만 있으므로 제한 기록도 메모리에만 둔다 (재시작하면 비워진다).
"""

from __future__ import annotations

import math
import os
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field

from fastapi import HTTPException, Request

# 버킷 이름 → (환경변수, 기본 허용 수, 창 길이 초). 0이면 그 제한을 끈다
LIMIT_DEFAULTS: dict[str, tuple[str, int, float]] = {
    "request": ("RATE_REQUESTS_PER_MIN", 600, 60.0),
    "session": ("RATE_SESSIONS_PER_HOUR", 30, 3600.0),
    "message": ("RATE_MESSAGES_PER_MIN", 40, 60.0),
}

LOOPBACK = frozenset({"127.0.0.1", "::1"})


@dataclass
class RateLimiter:
    """키(IP)·버킷마다 최근 요청 시각을 세는 슬라이딩 윈도."""

    limits: dict[str, tuple[int, float]]
    now: Callable[[], float] = time.monotonic
    max_keys: int = 10_000
    _hits: dict[tuple[str, str], deque[float]] = field(default_factory=dict)

    @classmethod
    def from_env(cls, env: dict[str, str] | None = None) -> RateLimiter:
        src = os.environ if env is None else env
        limits = {name: (int(src.get(var, str(n))), win) for name, (var, n, win) in LIMIT_DEFAULTS.items()}
        return cls(limits=limits)

    def hit(self, key: str, bucket: str) -> float | None:
        """요청 하나를 센다. 허용이면 None, 넘쳤으면 다시 될 때까지 남은 초 (넘친 요청은 세지 않는다)."""
        allowed, window = self.limits.get(bucket, (0, 0.0))
        if allowed <= 0:
            return None
        t = self.now()
        q = self._hits.get((key, bucket))
        if q is None:
            if len(self._hits) >= self.max_keys:
                self._prune(t)
            q = self._hits.setdefault((key, bucket), deque())
        while q and q[0] <= t - window:
            q.popleft()
        if len(q) >= allowed:
            return q[0] + window - t
        q.append(t)
        return None

    def _prune(self, t: float) -> None:
        """창이 지난 기록을 버린다. 그래도 가득하면 가장 오래된 키부터 버린다."""
        for k in list(self._hits):
            win = self.limits.get(k[1], (0, 0.0))[1]
            q = self._hits[k]
            if not q or q[-1] <= t - win:
                del self._hits[k]
        while len(self._hits) >= self.max_keys:
            del self._hits[next(iter(self._hits))]


def buckets_for(method: str, path: str) -> list[str]:
    """요청이 세어질 버킷들. 모든 요청은 request, 세션 생성·메시지는 따로 한 번 더."""
    out = ["request"]
    if method == "POST" and path.rstrip("/") == "/api/sessions":
        out.append("session")
    elif method == "POST" and path.endswith("/messages"):
        out.append("message")
    return out


def client_key(request: Request) -> str:
    # 프록시 뒤라면 uvicorn --proxy-headers가 client.host를 실제 주소로 바꿔 둔다
    return request.client.host if request.client else "unknown"


def enforce_rate_limit(request: Request) -> None:
    """라우터 의존성. 넘치면 429."""
    limiter: RateLimiter | None = getattr(request.app.state, "limits", None)
    if limiter is None:
        return
    key = client_key(request)
    if key in LOOPBACK:  # 로컬 플레이 테스트·e2e. 배포에서는 프록시가 실제 주소를 넘겨준다
        return
    for bucket in buckets_for(request.method, request.url.path):
        wait = limiter.hit(key, bucket)
        if wait is not None:
            raise HTTPException(
                status_code=429, detail="rate_limited", headers={"Retry-After": str(max(1, math.ceil(wait)))}
            )
