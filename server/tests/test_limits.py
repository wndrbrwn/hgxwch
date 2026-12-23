"""IP별 요청 제한과 세션 저장소 상한 (architecture 8)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.api.limits import RateLimiter, buckets_for
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import GameError, SessionStore
from app.main import create_app


class FakeTime:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


@pytest.fixture(scope="module")
def content():  # type: ignore[no-untyped-def]
    return load_content(default_content_dir())


# ----------------------------------------------------------------------------- RateLimiter


def test_window_allows_then_blocks_then_recovers() -> None:
    clock = FakeTime()
    lim = RateLimiter(limits={"message": (3, 60.0)}, now=clock)
    assert [lim.hit("1.1.1.1", "message") for _ in range(3)] == [None, None, None]
    clock.t += 10
    wait = lim.hit("1.1.1.1", "message")
    assert wait == pytest.approx(50.0)
    # 다른 주소는 따로 센다
    assert lim.hit("2.2.2.2", "message") is None
    clock.t += 50
    assert lim.hit("1.1.1.1", "message") is None


def test_blocked_requests_are_not_counted() -> None:
    clock = FakeTime()
    lim = RateLimiter(limits={"session": (1, 100.0)}, now=clock)
    assert lim.hit("ip", "session") is None
    for _ in range(50):
        clock.t += 1
        assert lim.hit("ip", "session") is not None
    clock.t = 1000.0 + 100.0
    assert lim.hit("ip", "session") is None


def test_zero_disables_and_unknown_bucket_is_free() -> None:
    lim = RateLimiter(limits={"request": (0, 60.0)})
    assert all(lim.hit("ip", "request") is None for _ in range(1000))
    assert lim.hit("ip", "nope") is None


def test_key_table_stays_bounded() -> None:
    clock = FakeTime()
    lim = RateLimiter(limits={"request": (5, 60.0)}, now=clock, max_keys=10)
    for i in range(100):
        lim.hit(f"10.0.0.{i}", "request")
    assert len(lim._hits) <= 10


def test_from_env_reads_overrides() -> None:
    lim = RateLimiter.from_env({"RATE_SESSIONS_PER_HOUR": "2", "RATE_MESSAGES_PER_MIN": "0"})
    assert lim.limits["session"] == (2, 3600.0)
    assert lim.limits["message"][0] == 0
    assert lim.limits["request"][0] > 0


def test_buckets_for() -> None:
    assert buckets_for("POST", "/api/sessions") == ["request", "session"]
    assert buckets_for("POST", "/api/sessions/abc/messages") == ["request", "message"]
    assert buckets_for("GET", "/api/sessions/abc/state") == ["request"]


# ----------------------------------------------------------------------------- API


def test_api_returns_429_with_retry_after(content) -> None:  # type: ignore[no-untyped-def]
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content)
    c = TestClient(app)  # with 없이: 수명 주기(실제 LLM 연결)를 건너뛴다
    app.state.limits = RateLimiter(limits={"request": (100, 60.0), "session": (2, 3600.0)})
    assert c.post("/api/sessions", json={}).status_code == 201
    assert c.post("/api/sessions", json={}).status_code == 201
    r = c.post("/api/sessions", json={})
    assert r.status_code == 429
    assert r.json()["code"] == "rate_limited"
    assert int(r.headers["Retry-After"]) >= 1
    # healthz는 제한 밖 (Render 헬스 체크)
    assert all(c.get("/healthz").status_code == 200 for _ in range(200))


def test_default_app_has_limits() -> None:
    assert isinstance(create_app().state.limits, RateLimiter)


# ----------------------------------------------------------------------------- SessionStore


def test_full_store_drops_only_long_idle_sessions(content) -> None:  # type: ignore[no-untyped-def]
    clock = FakeTime()
    store = SessionStore(content, max_sessions=2, pressure_idle_sec=600, now=clock)
    a = store.create()
    clock.t += 1
    b = store.create()
    clock.t += 1
    store.get(a.session_id, a.token)  # a를 다시 쓴다 → b가 가장 오래 안 쓴 세션
    # 둘 다 방금 썼다: 지우지 않고 새 세션을 거절한다
    with pytest.raises(GameError, match="server_full"):
        store.create()
    assert len(store) == 2
    clock.t += 601
    store.touch(a.session_id)  # a는 스트림을 열어 둔 채다
    c = store.create()  # b만 오래 쉬었다
    assert store.get(a.session_id, a.token) is a and store.get(c.session_id, c.token) is c
    with pytest.raises(GameError, match="session_not_found"):
        store.get(b.session_id, b.token)


def test_api_full_store_answers_429(content) -> None:  # type: ignore[no-untyped-def]
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content, max_sessions=1)
    c = TestClient(app)
    assert c.post("/api/sessions", json={}).status_code == 201
    r = c.post("/api/sessions", json={})
    assert r.status_code == 429 and r.json()["code"] == "server_full"


def test_store_expires_idle_sessions(content) -> None:  # type: ignore[no-untyped-def]
    clock = FakeTime()
    store = SessionStore(content, idle_ttl_sec=3600, now=clock)
    a = store.create()
    b = store.create()
    clock.t += 3000
    store.get(b.session_id, b.token)
    clock.t += 1000  # a는 4000초, b는 1000초 쉼
    with pytest.raises(GameError, match="session_not_found"):
        store.get(a.session_id, a.token)
    assert store.get(b.session_id, b.token) is b
    clock.t += 3601
    store.create()  # 만들 때도 오래 쉰 세션을 치운다
    assert len(store) == 1


def test_wrong_token_does_not_keep_session_alive(content) -> None:  # type: ignore[no-untyped-def]
    clock = FakeTime()
    store = SessionStore(content, idle_ttl_sec=100, now=clock)
    a = store.create()
    for _ in range(5):
        clock.t += 30
        with pytest.raises(GameError, match="invalid_token"):
            store.get(a.session_id, "wrong")
    with pytest.raises(GameError, match="session_not_found"):
        store.get(a.session_id, a.token)


def test_store_from_env(content, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setenv("SESSION_MAX", "7")
    monkeypatch.setenv("SESSION_IDLE_HOURS", "2")
    store = SessionStore.from_env(content)
    assert store.max_sessions == 7
    assert store.idle_ttl_sec == 7200


def test_loopback_is_not_limited(content) -> None:  # type: ignore[no-untyped-def]
    app = create_app()
    app.state.sessions = SessionStore(content)
    app.state.limits = RateLimiter(limits={"request": (1, 60.0)})
    local = TestClient(app, client=("127.0.0.1", 5000))
    assert all(
        local.get("/api/sessions/x/state", headers={"X-Session-Token": "t"}).status_code == 404
        for _ in range(5)
    )
    remote = TestClient(app, client=("203.0.113.9", 5000))
    codes = [
        remote.get("/api/sessions/x/state", headers={"X-Session-Token": "t"}).status_code for _ in range(2)
    ]
    assert codes == [404, 429]


def test_oversized_body_is_rejected_before_parsing() -> None:
    from app.api.models import ErrorBody

    c = TestClient(create_app())
    big = '{"difficulty": "normal", "pad": "' + "x" * 20_000 + '"}'
    res = c.post("/api/sessions", content=big, headers={"Content-Type": "application/json"})
    assert res.status_code == 413
    assert ErrorBody.model_validate(res.json()).code == "body_too_large"


def test_chunked_oversized_body_is_rejected() -> None:
    c = TestClient(create_app())

    def chunks():  # type: ignore[no-untyped-def]
        for _ in range(40):
            yield b"x" * 1000

    res = c.post("/api/sessions", content=chunks(), headers={"Content-Type": "application/json"})
    assert res.status_code == 413


def test_forged_loopback_forwarded_for_is_still_limited(content) -> None:  # type: ignore[no-untyped-def]
    app = create_app()
    app.state.sessions = SessionStore(content)
    app.state.limits = RateLimiter(limits={"request": (1, 60.0)})
    # 프록시 헤더 처리 뒤 client.host가 127.0.0.1이 된 상황
    c = TestClient(app, client=("127.0.0.1", 5000))
    h = {"X-Session-Token": "t", "X-Forwarded-For": "127.0.0.1"}
    codes = [c.get("/api/sessions/x/state", headers=h).status_code for _ in range(2)]
    assert codes == [404, 429]


def test_only_the_edge_may_say_who_is_calling(content) -> None:  # type: ignore[no-untyped-def]
    app = create_app()
    app.state.sessions = SessionStore(content)
    app.state.limits = RateLimiter(limits={"request": (1, 60.0)})
    app.state.edge_secret = "s" * 32
    c = TestClient(app)
    path = "/api/sessions/x/state"
    base = {"X-Session-Token": "t"}
    assert c.get(path, headers={**base, "X-Client-IP": "203.0.113.1"}).status_code == 403
    assert c.get(path, headers={**base, "X-Edge-Secret": "wrong"}).status_code == 403
    assert c.get("/healthz").status_code == 200
    edge = {**base, "X-Edge-Secret": "s" * 32}

    def code(ip: str) -> int:
        # 플레이어가 꾸민 X-Forwarded-For는 보지 않는다
        return c.get(path, headers={**edge, "X-Client-IP": ip, "X-Forwarded-For": "127.0.0.1"}).status_code

    assert [code("203.0.113.1"), code("203.0.113.1"), code("203.0.113.2")] == [404, 429, 404]
    # IPv6은 /64가 한 집이다
    assert [code("2001:db8:1:1::1"), code("2001:db8:1:1::2"), code("2001:db8:1:2::1")] == [404, 429, 404]
