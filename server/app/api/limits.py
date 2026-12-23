"""IP별 요청 제한 (architecture 8. 보안).

공개 서버에서 한 출처가 세션을 마구 만들거나 LLM 호출을 쏟아내지 못하게 한다.
세션은 메모리에만 있으므로 제한 기록도 메모리에만 둔다 (재시작하면 비워진다).
"""

from __future__ import annotations

import hmac
import ipaddress
import math
import os
import time
from collections import deque
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field

from fastapi import HTTPException, Request
from starlette.types import ASGIApp, Message, Receive, Scope, Send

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
    if method == "POST" and path.rstrip("/") in ("/api/sessions", "/api/sessions/restore"):
        out.append("session")
    elif method == "POST" and path.endswith("/messages"):
        out.append("message")
    return out


EDGE_HEADER = "x-edge-secret"
EDGE_IP_HEADER = "x-client-ip"


def _source_of(address: str) -> str:
    """IPv6은 한 집이 /64를 통째로 받는다. 끝자리만 바꿔 제한을 피하지 못하게 앞부분만 본다."""
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return address
    if ip.version == 6:
        if ip.ipv4_mapped is not None:
            return str(ip.ipv4_mapped)
        return str(ipaddress.ip_network((ip, 64), strict=False))
    return str(ip)


def client_key(request: Request) -> str:
    """요청을 보낸 곳. 앞단(deploy/edge)을 쓰면 앞단이 적어 준 주소, 아니면 연결된 주소."""
    if getattr(request.app.state, "edge_secret", None):  # 비밀값이 맞는지는 enforce_edge가 먼저 본다
        return _source_of(request.headers.get(EDGE_IP_HEADER, "unknown"))
    # 프록시 뒤라면 uvicorn --proxy-headers가 client.host를 실제 주소로 바꿔 둔다
    peer = getattr(request, "client", None)
    return _source_of(peer.host) if peer else "unknown"


async def enforce_edge(request: Request) -> None:
    """EDGE_SECRET이 있으면 앞단을 거친 요청만 받는다. 서버 주소로 바로 들어와 접속 주소를 꾸미지 못하게."""
    secret: str | None = getattr(request.app.state, "edge_secret", None)
    if not secret:
        return
    given = request.headers.get(EDGE_HEADER, "")
    if not hmac.compare_digest(given.encode(), secret.encode()):
        raise HTTPException(status_code=403, detail="edge_only")


async def enforce_rate_limit(request: Request) -> None:
    """라우터 의존성. 넘치면 429."""
    limiter: RateLimiter | None = getattr(request.app.state, "limits", None)
    if limiter is None:
        return
    key = client_key(request)
    # 로컬 플레이 테스트·e2e만 뺀다. X-Forwarded-For가 있으면 프록시를 거친 것이라 빼지 않는다
    # ('X-Forwarded-For: 127.0.0.1'을 꾸며 보내도 제한을 피하지 못한다)
    if key in LOOPBACK and "x-forwarded-for" not in request.headers:
        return
    for bucket in buckets_for(request.method, request.url.path):
        wait = limiter.hit(key, bucket)
        if wait is not None:
            raise HTTPException(
                status_code=429, detail="rate_limited", headers={"Retry-After": str(max(1, math.ceil(wait)))}
            )


class BodySizeLimit:
    """요청 본문 크기 상한 (ASGI 미들웨어). 길이 제한이 없는 문자열 필드도 이 이상은 못 들어온다."""

    def __init__(
        self, app: ASGIApp, max_bytes: int = 16_384, by_path: Mapping[str, int] | None = None
    ) -> None:
        self.app = app
        self.max_bytes = max_bytes
        self.by_path = dict(by_path or {})  # 큰 본문을 받는 경로만 따로

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or self.max_bytes <= 0:
            await self.app(scope, receive, send)
            return
        max_bytes = max(self.max_bytes, self.by_path.get(scope.get("path", ""), 0))
        for name, value in scope.get("headers", []):
            if name == b"content-length" and value.isdigit() and int(value) > max_bytes:
                await _too_large(send)
                return
        # 본문을 먼저 끝까지 받아 본다 (작다). 넘치면 앱에 넘기지 않는다
        chunks: list[bytes] = []
        seen = 0
        while True:
            msg = await receive()
            if msg["type"] != "http.request":  # 연결 끊김
                return
            chunk = msg.get("body", b"")
            seen += len(chunk)
            if seen > max_bytes:
                await _too_large(send)
                return
            chunks.append(chunk)
            if not msg.get("more_body", False):
                break
        replayed = False

        async def replay() -> Message:
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": b"".join(chunks), "more_body": False}
            return await receive()

        await self.app(scope, replay, send)


async def _too_large(send: Send) -> None:
    body = b'{"code":"body_too_large","message":"body_too_large"}'
    await send(
        {
            "type": "http.response.start",
            "status": 413,
            "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())],
        }
    )
    await send({"type": "http.response.body", "body": body})
