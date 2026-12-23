"""API 명세 v0 테스트.

- architecture.md 6장의 경로가 모두 있다
- SSE 이벤트 타입이 모두 있다
- 클라이언트로 나가는 스키마에 서버 전용 정보가 없다 (원칙 1·3)
- 커밋된 openapi.draft.json이 코드와 같다 (명세와 코드가 어긋나지 않게)
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api.export import render
from app.main import create_app

DRAFT = Path(__file__).resolve().parents[1] / "openapi.draft.json"


@pytest.fixture(scope="module")
def spec() -> dict[str, Any]:
    return create_app().openapi()


ARCHITECTURE_PATHS = [
    ("post", "/api/sessions"),
    ("get", "/api/sessions/{session_id}/state"),
    ("post", "/api/sessions/{session_id}/messages"),
    ("post", "/api/sessions/{session_id}/actions"),
    ("get", "/api/sessions/{session_id}/bbs/search"),
    ("get", "/api/sessions/{session_id}/homepage/{page}"),
    ("post", "/api/sessions/{session_id}/advance"),
    ("post", "/api/sessions/{session_id}/choices"),
]
PROPOSED_PATHS = [
    ("get", "/api/sessions/{session_id}/events"),
    ("get", "/api/sessions/{session_id}/letters/{version}"),
    ("post", "/api/sessions/{session_id}/save"),
    ("post", "/api/sessions/restore"),
]


@pytest.mark.parametrize(("method", "path"), ARCHITECTURE_PATHS)
def test_architecture_paths_present(spec: dict[str, Any], method: str, path: str) -> None:
    op = spec["paths"][path][method]
    assert "x-proposal" not in op


@pytest.mark.parametrize(("method", "path"), PROPOSED_PATHS)
def test_proposed_paths_are_marked(spec: dict[str, Any], method: str, path: str) -> None:
    assert spec["paths"][path][method]["x-proposal"] is True


def test_no_unlisted_paths(spec: dict[str, Any]) -> None:
    listed = {p for _, p in ARCHITECTURE_PATHS + PROPOSED_PATHS}
    assert set(spec["paths"]) == listed


def test_sse_event_types(spec: dict[str, Any]) -> None:
    sse = spec["components"]["schemas"]["SseEvent"]
    types = set(sse["discriminator"]["mapping"])
    assert types == {
        "npc_typing", "npc_message", "npc_join", "npc_leave", "system",
        "rule_violation", "clue_unlocked", "event", "state_patch",
    }  # fmt: skip


@pytest.mark.parametrize("path", ["/api/sessions/{session_id}/messages", "/api/sessions/{session_id}/events"])
def test_sse_responses_reference_event_union(spec: dict[str, Any], path: str) -> None:
    op = next(iter(spec["paths"][path].values()))
    content = op["responses"]["200"]["content"]
    assert content == {"text/event-stream": {"schema": {"$ref": "#/components/schemas/SseEvent"}}}


# 클라이언트에 절대 나가면 안 되는 이름들 (진상, 규칙 출처, 본명, 내부 수치)
FORBIDDEN_FIELDS = {
    "author", "origin", "motive", "tell", "real_name", "real_names", "trust", "flags",
    "secret", "secrets", "fact", "facts", "knows", "never_say", "hides", "truth", "mood",
}  # fmt: skip
# 플레이어가 보내는 요청에만 허용 (본명 입력)
ALLOWED = {("SignupAction", "real_name")}


def test_no_server_only_fields(spec: dict[str, Any]) -> None:
    leaks = [
        (name, field)
        for name, schema in spec["components"]["schemas"].items()
        for field in schema.get("properties", {})
        if field in FORBIDDEN_FIELDS and (name, field) not in ALLOWED
    ]
    assert leaks == []


def test_response_models_never_echo_real_name(spec: dict[str, Any]) -> None:
    text = json.dumps({k: v for k, v in spec["components"]["schemas"].items() if k != "SignupAction"})
    assert "real_name" not in text


def test_draft_matches_code() -> None:
    assert DRAFT.read_text(encoding="utf-8") == render(), "uv run python -m app.api.export 로 다시 만들 것"


def test_missing_token_rejected() -> None:
    client = TestClient(create_app())
    assert client.get("/api/sessions/x/state").status_code == 422


def test_unknown_action_type_rejected() -> None:
    client = TestClient(create_app())
    res = client.post("/api/sessions/x/actions", headers={"X-Session-Token": "t"}, json={"type": "set_flag"})
    assert res.status_code == 422


def test_errors_use_error_body_shape() -> None:
    """HTTP 오류는 명세의 ErrorBody {code, message}로 나간다."""
    from app.api.models import ErrorBody
    from app.content import load_content
    from app.content.loader import default_content_dir
    from app.game import SessionStore

    app = create_app()
    app.state.sessions = SessionStore(load_content(default_content_dir()))
    client = TestClient(app)
    res = client.get("/api/sessions/nope/state", headers={"X-Session-Token": "t"})
    assert res.status_code == 404
    assert ErrorBody.model_validate(res.json()).code == "session_not_found"


def test_api_routes_run_on_the_event_loop() -> None:
    """동기 경로 함수는 스레드풀에서 돌아 SSE 스트림과 세션 상태를 동시에 바꿀 수 있다."""
    import inspect

    from fastapi.routing import APIRoute

    from app.api.limits import enforce_rate_limit
    from app.api.routes import router

    routes = [r for r in router.routes if isinstance(r, APIRoute)]
    assert routes
    assert [r.path for r in routes if not inspect.iscoroutinefunction(r.endpoint)] == []
    assert inspect.iscoroutinefunction(enforce_rate_limit)
