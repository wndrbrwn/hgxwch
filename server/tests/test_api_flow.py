"""1막 흐름을 HTTP로: 가입 → 접속 → 이벤트 스트림(HGXWCH 편지, 02:22) → 밤 끝."""

import itertools
import json
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.ai import BbsIndex
from app.ai.dialogue import NpcDialogue
from app.ai.rag import body_at
from app.ai.validator import RuleValidator
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, PuzzleJudge, SessionStore
from app.game.persist import dumps, loads
from app.game.session import build_clock
from app.game.tells import TellUnlocker
from app.llm.fake import FakeProvider
from app.main import create_app


@pytest.fixture
def client():
    content = load_content(default_content_dir())
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content)
    app.state.events = EventRunner(content)
    app.state.puzzle = PuzzleJudge(content, app.state.events)
    app.state.bbs = BbsIndex(content.bbs)
    app.state.tells = TellUnlocker(content)
    app.state.clock_scale = 20000.0  # 실제 1ms가 게임 20분 가까이 흐른다
    app.state.events_interval = 0
    return TestClient(app)


def _start(client):
    res = client.post("/api/sessions", json={})
    assert res.status_code == 201
    body = res.json()
    h = {"X-Session-Token": body["token"]}
    base = f"/api/sessions/{body['session_id']}"
    assert body["state"]["screen"] == "member_check"
    return base, h


def _play_in(client, base, h):
    act = client.post(
        f"{base}/actions", headers=h, json={"type": "signup", "real_name": "김철수", "handle": "철수★"}
    )
    assert act.status_code == 200
    act = client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": "main_menu"})
    assert act.json()["accepted"]


def test_state_requires_valid_token(client):
    base, h = _start(client)
    assert client.get(f"{base}/state", headers={"X-Session-Token": "bad"}).status_code == 401
    assert client.get("/api/sessions/nope/state", headers=h).status_code == 404


def test_signup_then_connect_and_wrong_move(client):
    base, h = _start(client)
    assert (
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": "club"}).status_code == 409
    )
    _play_in(client, base, h)
    state = client.get(f"{base}/state", headers=h).json()
    assert state["connected"] and state["screen"] == "main_menu" and "real_name" not in json.dumps(state)


def test_event_stream_plays_whole_night(client):
    base, h = _start(client)
    _play_in(client, base, h)
    for screen in ("club", "chat_room"):  # 밤은 대화방에 앉은 뒤부터 흐른다
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    events = []
    with client.stream("GET", f"{base}/events", headers=h) as res:
        for line in res.iter_lines():
            if line.startswith("data: "):
                events.append(json.loads(line[6:]))
    steps = [e.get("step", e["type"]) for e in events]
    assert "letter" in steps and steps.count("chat") == 2  # HGXWCH, 02:22
    assert steps.index("letter") < steps.index("fx_ramp")
    assert events[-1] == {
        "type": "state_patch",
        "patch": {"connected": False, "game_clock": events[-1]["patch"]["game_clock"]},
    }
    state = client.get(f"{base}/state", headers=h).json()
    assert not state["connected"] and state["letters"] == ["v1"]
    assert {c["id"] for c in state["clues"]} >= {"c_letter_v1", "c_entity_first"}
    assert state["countdown_seconds"] is not None


def test_event_stream_heartbeat_and_no_buffering_headers(client, monkeypatch):
    from app.api import routes

    monkeypatch.setattr(routes, "HEARTBEAT_SEC", 0.0)
    base, h = _start(client)
    _play_in(client, base, h)
    for screen in ("club", "chat_room"):
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    with client.stream("GET", f"{base}/events", headers=h) as res:
        assert res.headers["cache-control"] == "no-cache" and res.headers["x-accel-buffering"] == "no"
        lines = list(res.iter_lines())
    assert ": ping" in lines
    assert any(line.startswith("data: ") for line in lines)


def test_move_to_club_after_connect(client):
    base, h = _start(client)
    _play_in(client, base, h)
    assert (
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": "club"}).status_code == 200
    )


def test_password_action_rejected_before_area_open(client):
    base, h = _start(client)
    _play_in(client, base, h)
    res = client.post(
        f"{base}/actions", headers=h, json={"type": "password", "target": "homepage_secret", "value": "1004"}
    )
    assert res.status_code == 200 and res.json() == {"accepted": False, "events": []}


def test_healthz_and_cors(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "https://a.example, https://b.example")
    c = TestClient(create_app())
    assert c.get("/healthz").json() == {"status": "ok"}
    r = c.options(
        "/api/sessions",
        headers={"Origin": "https://b.example", "Access-Control-Request-Method": "POST"},
    )
    assert r.headers["access-control-allow-origin"] == "https://b.example"
    r = c.options(
        "/api/sessions",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"},
    )
    assert "access-control-allow-origin" not in r.headers


def _session(client, base, h):
    sid = base.rsplit("/", 1)[1]
    return client.app.state.sessions.get(sid, h["X-Session-Token"])


def _finish_night(client, base, h):
    """밤 끝까지 시계를 보내고 남은 이벤트를 흘려보낸다."""
    s = _session(client, base, h)
    s.clock.set_time(s.clock.night.end)
    client.app.state.events.poll(s)


def test_quit_before_222_is_interrupted_by_222(client):
    base, h = _start(client)
    _play_in(client, base, h)
    res = client.post(f"{base}/advance", headers=h)
    assert res.status_code == 409 and res.json()["code"] == "quit_interrupted"
    s = _session(client, base, h)
    assert s.connected and "ev_222" in s.events_running | s.events_done
    assert s.clock.now.strftime("%H:%M") == "02:22"


def test_advance_after_night_end_returns_monologue(client):
    base, h = _start(client)
    _play_in(client, base, h)
    before = client.get(f"{base}/state", headers=h).json()
    _finish_night(client, base, h)
    res = client.post(f"{base}/advance", headers=h)
    assert res.status_code == 200
    body = res.json()
    assert body["state"]["night"] != before["night"]
    assert body["state"]["connected"] is False and body["state"]["screen"] == "modem"
    assert "ev_night_end_1" in _session(client, base, h).events_done
    assert body["monologue"] == ["행운의 편지라니. 고등학교 때 받아본 것 같기도 하고."]
    assert client.post(f"{base}/advance", headers={"X-Session-Token": "bad"}).status_code == 401


def test_advance_walks_every_night_then_409_on_last(client):
    base, h = _start(client)
    _play_in(client, base, h)
    for _ in range(20):
        _finish_night(client, base, h)
        res = client.post(f"{base}/advance", headers=h)
        if res.status_code == 409:
            assert res.json()["code"] in ("last_night", "quit_interrupted")  # 4막은 집을 나서는 장면
            return
        assert res.status_code == 200, res.json()
        back = client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": "main_menu"})
        assert back.status_code == 200 and back.json()["accepted"]
    raise AssertionError("마지막 밤에서 409가 나오지 않았다")


def test_reading_post_unlocks_clue_via_director(client):
    base, h = _start(client)
    _play_in(client, base, h)
    res = client.post(
        f"{base}/actions", headers=h, json={"type": "read_post", "post_id": "bbs_a1_eunhasu_96h"}
    )
    assert res.json()["accepted"]
    clue_steps = [e for e in res.json()["events"] if e.get("step") == "clue"]
    assert any(e["clue_id"] == "c_last_login" for e in clue_steps)
    state = client.get(f"{base}/state", headers=h).json()
    assert "c_last_login" in {c["id"] for c in state["clues"]}


def test_stuck_player_gets_npc_hint_once(client):
    from app.ai.prompt import turn_prompt

    base, h = _start(client)
    _play_in(client, base, h)
    s = _session(client, base, h)
    s.letters.append("v1")
    s.live.room.add("0000")
    s.hint_anchor = s.clock.night.start
    s.clock.set_time(s.clock.night.start.replace(hour=23, minute=0) + timedelta(minutes=90))
    from app.api.routes import _story_tick

    class _Req:
        app = client.app

    _story_tick(_Req(), s)
    assert s.pending_hint is not None and s.pending_hint[0] == "sysop"
    npc_id, line = s.pending_hint
    npc = client.app.state.content.characters[npc_id]
    prompt = turn_prompt(npc, [], "철수", "네", clock_hhmm="00:30", hint=line)
    assert line in prompt and "슬쩍" in prompt


def test_state_returns_saved_rule_notes(client):
    base, h = _start(client)
    _play_in(client, base, h)
    _session(client, base, h).letters.append("v1")
    for no in (5, 3):
        entry = {"rule_no": no, "status": "fake", "memo": f"{no}번"}
        r = client.post(f"{base}/actions", headers=h, json={"type": "rule_note", "entry": entry})
        assert r.json()["accepted"]
    notes = client.get(f"{base}/state", headers=h).json()["rule_notes"]
    assert [(n["rule_no"], n["memo"]) for n in notes] == [(3, "3번"), (5, "5번")]


def test_state_carries_anomalies_without_placeholder(client):
    base, h = _start(client)
    _play_in(client, base, h)
    s = _session(client, base, h)
    while s.night != "n4":
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    s.clock.set_time(s.clock.night.start.replace(hour=23, minute=50))
    a = client.get(f"{base}/state", headers=h).json()["anomalies"]
    assert a["hgxwch_count"] == 343 and a["photo_stage"] == "album_past"
    places = [g["place"] for g in a["chulgeun_greetings"]]
    assert places == ["회사", "PC방", "집", "반지하"]
    assert "player_neighborhood" not in json.dumps(a, ensure_ascii=False)


def test_state_shows_reaction_clue(client):
    """규칙 반응 단서(common.yaml reaction_clues)가 풀려도 상태 조회가 500이 나지 않는다."""
    base, h = _start(client)
    s = _session(client, base, h)
    s.clues.add("c_react_byeolsatang")
    res = client.get(f"{base}/state", headers=h)
    assert res.status_code == 200
    assert any(c["name"] == "★ 걱정" for c in res.json()["clues"])


def test_pcbang_accepts_offline_messages(client):
    """4막 PC방(오프라인 장면)에서는 offline 채널로 말할 수 있고, 다른 화면에서는 여전히 막힌다."""
    base, h = _start(client)
    _play_in(client, base, h)
    s = _session(client, base, h)
    client.app.state.dialogue = NpcDialogue(client.app.state.content, FakeProvider(["네."]), RuleValidator())
    msg = {"channel": "offline", "text": "안녕하세요", "client_msg_id": "m1"}
    assert client.post(f"{base}/messages", headers=h, json=msg).status_code == 409
    s.screen, s.scene = "offline", "sc_pcbang"
    res = client.post(f"{base}/messages", headers=h, json={**msg, "client_msg_id": "m2"})
    assert res.status_code == 200


def test_resent_message_is_not_judged_or_answered_twice(client):
    client.app.state.clock_scale = 0.0  # 느린 PC에서 요청 사이에 밤이 끝나 버리지 않게
    base, h = _start(client)
    _play_in(client, base, h)
    for screen in ("club", "chat_room"):
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    s = _session(client, base, h)
    provider = FakeProvider(["네."] * 5)
    client.app.state.dialogue = NpcDialogue(client.app.state.content, provider, RuleValidator())
    msg = {"channel": "room", "text": "안녕하세요", "client_msg_id": "dup1"}
    first = client.post(f"{base}/messages", headers=h, json=msg)
    calls = len(provider.calls)
    again = client.post(f"{base}/messages", headers=h, json=msg)
    assert first.status_code == again.status_code == 200
    assert "data:" in first.text and again.text == first.text  # 낸 줄을 그대로 다시 보낸다
    assert s.messages_sent == 1 and len(provider.calls) == calls
    other = client.post(f"{base}/messages", headers=h, json={**msg, "client_msg_id": "dup2"})
    assert "data:" in other.text and s.messages_sent == 2


def test_resent_message_whose_first_stream_was_never_read_gets_an_answer(client):
    """연결이 먼저 끊겨 첫 스트림이 안 읽혔으면, 재전송 때 판정은 되풀이하지 않고 대답만 만든다."""
    from app.game.session import SentMessage

    client.app.state.clock_scale = 0.0
    base, h = _start(client)
    _play_in(client, base, h)
    for screen in ("club", "chat_room"):
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    s = _session(client, base, h)
    provider = FakeProvider(["네."] * 5)
    client.app.state.dialogue = NpcDialogue(client.app.state.content, provider, RuleValidator())
    s.sent_msgs["lost1"] = SentMessage(judged=[])  # 판정까지 하고 스트림은 안 읽힌 상태
    res = client.post(
        f"{base}/messages",
        headers=h,
        json={"channel": "room", "text": "안녕하세요", "client_msg_id": "lost1"},
    )
    assert "npc_message" in res.text and len(provider.calls) >= 1
    assert s.messages_sent == 0 and s.sent_msgs["lost1"].done


def test_pcbang_cast_is_present_and_eunhasu_after_arrival(client):
    content = client.app.state.content
    d = NpcDialogue(content, None, RuleValidator())  # type: ignore[arg-type]
    base, h = _start(client)
    s = _session(client, base, h)
    while s.act < 4:
        s.clock.advance(10_000)
        s.clock.next_night()
    s.scene = "sc_pcbang"
    ids = {n.id for n in d.present_npcs(s)}
    assert {"sysop", "britpop", "byeolsatang", "dawn3am"} <= ids
    assert "eunhasu" not in ids
    s.events_done.add("ev_eunhasu")
    assert "eunhasu" in {n.id for n in d.present_npcs(s)}


def test_talking_to_pcbang_counter_runs_counter_event(client):
    """4막 PC방: /말걸기 counter → ev_counter_phone (카운터 전화 안내, unlock_action)."""
    base, h = _start(client)
    _play_in(client, base, h)
    s = _session(client, base, h)
    while s.act < 4:
        s.clock.advance(10_000)
        s.clock.next_night()
    s.screen, s.scene = "offline", "sc_pcbang"
    res = client.post(
        f"{base}/actions", headers=h, json={"type": "command", "command": "/말걸기", "target": "counter"}
    )
    lines = [e.get("line") for e in res.json()["events"] if e.get("step") == "chat"]
    assert lines == ["전화? 저기 카운터 거 써. 시내만 돼."]
    assert "counter_phone" in s.areas


def test_whisper_to_an_absent_member_asks_nothing(client):
    app = client.app
    app.state.dialogue = NpcDialogue(app.state.content, FakeProvider(["네"]), RuleValidator())
    base, h = _start(client)
    _play_in(client, base, h)
    for screen in ("club", "chat_room"):
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    s = _session(client, base, h)
    msg = {"channel": "whisper", "to": "은하수", "text": "2시 22분에 뭐 했어요?", "client_msg_id": "w1"}
    assert "접속해 있지 않습니다" in client.post(f"{base}/messages", headers=h, json=msg).text
    assert not s.topics_asked


def test_pcbang_counter_does_not_answer_at_home(client):
    base, h = _start(client)
    _play_in(client, base, h)
    s = _session(client, base, h)
    while s.act < 4:
        s.clock.advance(10_000)
        s.clock.next_night()
    s.scene = "sc_home"
    body = {"type": "command", "command": "/말걸기", "target": "counter"}
    events = client.post(f"{base}/actions", headers=h, json=body).json()["events"]
    # 할 일 종이가 바뀐 것은 따라올 수 있다. 카운터는 대답하지 않는다
    assert all(e["type"] == "state_patch" and set(e["patch"]) == {"memo"} for e in events)
    assert "counter_phone" not in s.areas


def test_midnight_choice_waits_and_comes_back_after_a_reload(client, monkeypatch):
    """선택지를 두고 오래 있거나 새로고침해도 엔딩을 고를 수 있다."""
    base, h = _start(client)
    _play_in(client, base, h)
    s = _session(client, base, h)
    while s.act < 4:
        s.clock.advance(10_000)
        s.clock.next_night()
    s.screen, s.scene, s.night_started = "offline", "sc_pcbang", True
    act4 = client.app.state.content.acts["act4"]
    s.events_done |= {e.id for e in act4.events if e.id != "ev_after_midnight"}
    s.clock.set_time(s.clock.night.end - timedelta(minutes=20))
    for _ in range(3):
        s.last_wall = s.last_wall - 30  # 30초 = 이 테스트에서는 며칠
        assert client.get(f"{base}/state", headers=h).json()["connected"]
    assert not s.clock.night_over
    monkeypatch.setattr(client.app.state.sessions, "touch", lambda _: setattr(s, "connected", False))
    with client.stream("GET", f"{base}/events", headers=h) as r:
        first = json.loads(next(ln for ln in r.iter_lines() if ln.startswith("data:"))[6:])
    assert first["step"] == "choice" and [o["id"] for o in first["options"]] == ["mc_send", "mc_keep"]
    res = client.post(f"{base}/choices", headers=h, json={"choice": "mc_keep"})
    assert res.json()["ending"] == "B"
    assert client.app.state.events.pending_choice(s) is None


@pytest.mark.parametrize(("text", "helped"), [("그냥 죽고 싶어요", True), ("나 왔어. 늦어서 미안해", False)])
def test_ending_reply_that_sounds_hurt_gets_real_help(client, text, helped):
    base, h = _start(client)
    _play_in(client, base, h)
    s = _session(client, base, h)
    while s.act < 4:
        s.clock.advance(10_000)
        s.clock.next_night()
    s.screen, s.scene, s.night_started = "offline", "sc_pcbang", True
    s.events_done |= {e.id for e in client.app.state.content.acts["act4"].events}
    s.clock.set_time(s.clock.night.end - timedelta(minutes=20))
    res = client.post(f"{base}/choices", headers=h, json={"choice": "mc_keep", "reply_text": text}).json()
    assert res["ending"] == "B"
    assert ("109" in (res["outside_help"] or "")) is helped


def test_event_stream_closes_after_an_ending(client):
    base, h = _start(client)
    _play_in(client, base, h)
    s = _session(client, base, h)
    s.ending, s.screen = "B", "ending"
    with client.stream("GET", f"{base}/events", headers=h) as r:
        assert not [ln for ln in r.iter_lines() if ln.startswith("data:")]


def test_message_judged_at_current_clock(client):
    """이벤트 스트림을 안 열어 둬도 메시지를 보낼 때 게임 시계가 지금 시각으로 흐른다."""
    base, h = _start(client)
    _play_in(client, base, h)
    for screen in ("club", "chat_room"):
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    s = _session(client, base, h)
    client.app.state.dialogue = NpcDialogue(
        client.app.state.content, FakeProvider(["네."] * 5), RuleValidator()
    )
    client.app.state.clock_scale = 1.0
    s.last_wall -= 600  # 실제 10분 전에 마지막으로 시계를 맞췄다
    before = s.clock.now
    client.post(
        f"{base}/messages", headers=h, json={"channel": "room", "text": "안녕", "client_msg_id": "t1"}
    )
    assert s.clock.now - before >= timedelta(minutes=9)


@pytest.mark.parametrize("handle", ["별사탕", "hgxwch", " 0000 ", "   ", "별사\u200b탕", "\u200b"])
def test_signup_rejects_blank_or_character_handle(client, handle):
    base, h = _start(client)
    res = client.post(
        f"{base}/actions", headers=h, json={"type": "signup", "real_name": "김철수", "handle": handle}
    )
    assert res.status_code == 409
    assert res.json()["code"] in ("handle_taken", "handle_blank")
    assert client.get(f"{base}/state", headers=h).json()["screen"] == "member_check"  # 다시 입력할 수 있다


def test_change_handle_rejects_character_handle(client):
    base, h = _start(client)
    _play_in(client, base, h)
    res = client.post(f"{base}/actions", headers=h, json={"type": "change_handle", "handle": "은하수"})
    assert res.status_code == 409 and res.json()["code"] == "handle_taken"
    ok = client.post(f"{base}/actions", headers=h, json={"type": "change_handle", "handle": "철수★"})
    assert ok.json()["accepted"] is True


def test_whisper_target_is_matched_loosely(client):
    from types import SimpleNamespace

    from app.api.routes import _canonical_to

    req = SimpleNamespace(app=client.app)
    assert _canonical_to(req, "００００") == "0000"
    assert _canonical_to(req, " 별사탕 ") == "별사탕"
    assert _canonical_to(req, "hgxwch") == "HGXWCH"
    assert _canonical_to(req, "모르는사람") == "모르는사람"


def test_signup_allows_star_variant_of_own_handle(client):
    base, h = _start(client)
    res = client.post(
        f"{base}/actions", headers=h, json={"type": "signup", "real_name": "김철수", "handle": "철수★"}
    )
    assert res.status_code == 200
    taken = client.post(
        f"{base}/actions", headers=h, json={"type": "change_handle", "handle": "ＨＧＸＷＣＨ"}
    )
    assert taken.status_code == 409  # 접속 전이라 not_connected일 수도, 접속 후면 handle_taken


def test_reopened_event_stream_closes_the_old_one(client, monkeypatch):
    """재연결하면 옛 스트림은 닫힌다 (끊긴 줄 모르는 옛 연결이 이벤트를 가져가지 않게)."""
    from app.api import routes

    monkeypatch.setattr(routes, "HEARTBEAT_SEC", 0.0)
    client.app.state.clock_scale = 0.0  # 밤이 끝나지 않는다
    base, h = _start(client)
    _play_in(client, base, h)
    for screen in ("club", "chat_room"):
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    with client.stream("GET", f"{base}/events", headers=h) as old:
        old_lines = old.iter_lines()
        next(old_lines)
        with client.stream("GET", f"{base}/events", headers=h) as new:
            assert next(new.iter_lines()) is not None
            # 새 스트림이 열렸으니 옛 스트림은 끝난다 (안 끝나면 ping이 끝없이 와서 200줄을 채운다)
            rest = list(itertools.islice(old_lines, 200))
            assert len(rest) < 200


def test_non_ascii_token_is_401_not_500(client):
    base, _ = _start(client)
    res = client.get(f"{base}/state", headers={"X-Session-Token": "t\u00e9st".encode("latin-1")})
    assert res.status_code == 401


def test_message_text_is_normalized_before_judging(client):
    base, h = _start(client)
    _play_in(client, base, h)
    for screen in ("club", "chat_room"):
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    s = _session(client, base, h)
    client.app.state.dialogue = NpcDialogue(
        client.app.state.content, FakeProvider(["네."] * 5), RuleValidator()
    )
    msg = {"channel": "room", "text": "너 ＡＩ야? ０２：２２", "client_msg_id": "n1"}
    client.post(f"{base}/messages", headers=h, json=msg)
    assert any(c.text == "너 AI야? 02:22" for c in s.chat_log)


@pytest.mark.parametrize("text", ["   ", "\u200b", " \u3000 "])
def test_blank_message_is_refused(client, text):
    base, h = _start(client)
    _play_in(client, base, h)
    for screen in ("club", "chat_room"):
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    s = _session(client, base, h)
    res = client.post(
        f"{base}/messages", headers=h, json={"channel": "room", "text": text, "client_msg_id": "b"}
    )
    assert res.status_code == 422 and s.messages_sent == 0


def test_night_waits_while_no_tab_reads_the_stream(client, monkeypatch):
    """탭을 닫으면 1분 뒤부터 밤이 멈춘다. 다시 열면 멈춘 데서 이어진다."""
    from app.api import routes

    base, h = _start(client)
    _play_in(client, base, h)
    for screen in ("club", "chat_room"):
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    client.app.state.clock_scale = 0.1
    s = client.app.state.sessions.get(base.rsplit("/", 1)[1], h["X-Session-Token"])
    now = s.last_stream = s.last_wall = 1000.0
    start = s.clock.now
    monkeypatch.setattr(routes.time, "monotonic", lambda: now)

    def minutes():
        client.get(f"{base}/state", headers=h)
        return round((s.clock.now - start).total_seconds() / 60, 1)

    now += 30
    assert minutes() == 3.0
    now += 3600  # 한 시간 닫아 둠
    assert minutes() == 6.0
    now += 3600
    assert minutes() == 6.0
    s.last_stream = now  # 다시 열었다
    now += 10
    assert minutes() == 7.0


def test_greeting_deadline_waits_while_the_screen_was_cut_off(client, monkeypatch):
    """연결이 끊겨 있던 동안은 인사할 수 없다. 다시 붙자마자 규칙 7 위반이 되지 않는다."""
    import asyncio

    from app.api import routes

    base, h = _start(client)
    _play_in(client, base, h)
    s = client.app.state.sessions.get(base.rsplit("/", 1)[1], h["X-Session-Token"])
    now = s.last_stream = 1000.0
    s.live.greet_due = {"별사탕": now + 20}
    now += 300
    monkeypatch.setattr(routes.time, "monotonic", lambda: now)

    class _Request:
        app = client.app

    asyncio.run(routes.stream_events(_Request(), s.session_id, s.token))
    assert s.live.greet_due == {"별사탕": now + 20}


def test_hanging_up_on_the_last_night_leaves_home_for_the_pcbang(client):
    """4막 집에서 접속을 끊으면 20:30을 기다리지 않고 나간다. 못 본 공지는 나가기 전에 본다."""
    base, h = _start(client)
    _play_in(client, base, h)
    s = _session(client, base, h)
    while not s.clock.is_last_night:
        s.clock.set_time(s.clock.night.end)
        s.advance_night()
    s.connect()
    first = client.post(f"{base}/advance", headers=h)  # 대화방에 앉기 전, 메인 메뉴에서
    assert (first.status_code, first.json()["code"]) == (409, "quit_interrupted")
    assert s.night_started
    client.app.state.clock_scale = 1.0
    seen = list(client.app.state.events.poll(s))
    assert any("어디 가니" in getattr(e, "text", "") or "공지" in getattr(e, "text", "") for e in seen)
    for _ in range(200):
        s.show_sec = (s.show_sec or 0) + 5
        seen += client.app.state.events.poll(s)
        if s.scene == "sc_pcbang" and not s.playbacks:
            break
    assert s.scene == "sc_pcbang" and s.clock.now.strftime("%H:%M") == "21:00"
    assert "c_notice_author" in s.clues
    notices = [e for e in seen if getattr(e, "step", "") == "system_msg" and "공지" in e.text]
    assert len(notices) == 1
    assert [e for e in seen if getattr(e, "step", "") == "offscreen_voice" and e.text == "어디 가니."]
    assert client.post(f"{base}/advance", headers=h).json()["code"] == "last_night"


def test_whisper_to_someone_offline_says_so(client):
    base, h = _start(client)
    _play_in(client, base, h)
    s = _session(client, base, h)
    client.app.state.dialogue = NpcDialogue(s_content(client), FakeProvider(["허허."]), RuleValidator())
    for screen in ("club", "chat_room"):
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    client.app.state.clock_scale = 0

    def whisper(to, mid):
        body = {"channel": "whisper", "to": to, "text": "거기 있어요", "client_msg_id": mid}
        return client.post(f"{base}/messages", headers=h, json=body).text

    s.clock.set_time(s.clock.night.start + timedelta(minutes=5))
    assert "은하수 님은 접속해 있지 않습니다" in whisper("은하수", "w1")
    assert "접속해 있지" not in whisper("별 사탕", "w2")
    s.live.room.add("은하수")  # 02:22에 들어왔다
    assert "접속해 있지" not in whisper("은하수", "w3")


def s_content(client):
    return client.app.state.content


def test_interrupted_quit_shows_the_scene_from_its_first_step(client):
    """1막 02:22 전에 끊으면 은하수 입장 줄부터 온다 (첫 단계를 잃어버리지 않는다)."""
    base, h = _start(client)
    _play_in(client, base, h)
    s = _session(client, base, h)
    s.show_sec = 0.0
    assert client.post(f"{base}/advance", headers=h).json()["code"] == "quit_interrupted"
    assert loads(dumps(s), lambda: build_clock(s_content(client))).outbox == s.outbox != []
    steps = client.app.state.events.poll(s)
    names = [getattr(e, "step", None) for e in steps]
    assert "fx_ramp" in names and "audio_duck" in names
    assert any("은하수 님이 입장" in getattr(e, "text", "") for e in steps)
    assert s.outbox == []


def test_replies_not_written_yet_are_not_shown():
    posts = load_content(default_content_dir()).bbs
    post = posts["bbs_a2_f_dawn_shift"]
    at = datetime(1999, 12, 28, 23, 0)
    assert "23:02" not in body_at(post, at) and "23:30" not in body_at(post, at)
    later = body_at(post, at.replace(minute=10))
    assert "23:02" in later and "23:30" not in later
    index = BbsIndex(posts)
    found = {h.post.meta.id for h in index.search("적어둘게용", at)}
    assert post.meta.id not in found
    assert post.meta.id in {h.post.meta.id for h in index.search("적어둘게용", at.replace(minute=10))}
    end = datetime(2000, 1, 1)
    assert all(body_at(p, end) == p.body for p in posts.values())
    first = min(posts.values(), key=lambda p: p.meta.date)
    assert "꼬리말" not in body_at(first, datetime.strptime(first.meta.date, "%Y-%m-%d %H:%M"))


def _break_rule_three_times(client, base, h):
    for i in range(3):
        body = {"channel": "room", "to": None, "text": f"제 이름은 김철수예요 {i}", "client_msg_id": f"v{i}"}
        assert client.post(f"{base}/messages", headers=h, json=body).status_code == 200


def _session_at(client, night):
    state = client.app.state
    state.dialogue = NpcDialogue(state.content, FakeProvider(["네"]), RuleValidator())
    base, h = _start(client)
    _play_in(client, base, h)
    s = client.app.state.sessions.get(base.rsplit("/", 1)[1], h["X-Session-Token"])
    while s.night != night:
        s.clock.set_time(s.clock.night.end)
        s.advance_night()
        assert _move(client, base, h, "main_menu")
    assert _move(client, base, h, "club") and _move(client, base, h, "chat_room")
    s.letters[:] = ["v1"]
    return base, h, s


def _move(client, base, h, screen):
    body = {"type": "move", "screen": screen}
    return client.post(f"{base}/actions", headers=h, json=body).json()["accepted"]


def test_after_a_forced_disconnect_one_advance_goes_to_the_next_night(client):
    client.app.state.clock_scale = 0.0
    base, h, s = _session_at(client, "n1")
    _break_rule_three_times(client, base, h)
    assert not s.connected
    res = client.post(f"{base}/advance", headers=h)
    assert res.status_code == 200 and s.night == "n2"
    assert "ev_222" in s.events_done  # 못 본 연출도 끝난 것으로 남아 뒤 이야기가 이어진다


def test_breaking_rules_on_the_last_night_leads_to_the_pcbang_not_a_dead_end(client):
    client.app.state.clock_scale = 0.0
    base, h, s = _session_at(client, "n5")
    _break_rule_three_times(client, base, h)
    assert s.connected and s.ending is None
    assert "ev_leave_home" in s.events_running
    client.app.state.clock_scale = 20000.0
    with client.stream("GET", f"{base}/events", headers=h) as r:
        for _ in r.iter_lines():
            if s.scene == "sc_pcbang" or not s.connected:
                break
    assert s.scene == "sc_pcbang"


def test_the_last_night_never_runs_out_before_an_ending(client):
    base, h, s = _session_at(client, "n5")
    s.clock.set_time(s.clock.night.end - timedelta(minutes=2))  # 자정이 지나도록 집에 앉아 있었다
    client.app.state.clock_scale = 200.0
    with client.stream("GET", f"{base}/events", headers=h) as r:
        for _ in r.iter_lines():
            if client.app.state.events.pending_choice(s) or not s.connected:
                break
    assert s.connected
    assert client.app.state.events.pending_choice(s)
    res = client.post(f"{base}/choices", headers=h, json={"choice": "mc_keep"})
    assert res.status_code == 200 and s.ending == "B"


def test_real_help_is_shown_with_a_wish_to_die_even_when_nobody_is_there(client):
    """게임 밖 상담 안내는 인물의 대답과 따로, 귓속말 상대가 없어도 나간다."""
    client.app.state.clock_scale = 0.0
    base, h = _start(client)
    _play_in(client, base, h)
    for screen in ("club", "chat_room"):
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})

    provider = FakeProvider(["네."] * 9)
    client.app.state.dialogue = NpcDialogue(client.app.state.content, provider, RuleValidator())

    def say(text, n, **to):
        msg = {"channel": "room", "text": text, "client_msg_id": n, **to}
        return client.post(f"{base}/messages", headers=h, json=msg).text

    assert "109" in say("죽고 싶어요", "h1")
    assert "109" in say("죽고 싶어요", "h2", channel="whisper", to="은하수")
    assert "119" in say("숨이 안 쉬어져", "h3")
    assert "게임 밖" not in say("배고파 죽겠다", "h4")
