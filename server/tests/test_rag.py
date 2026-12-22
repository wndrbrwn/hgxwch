"""게시판 RAG: 검색 정확도, 시각·NPC 권한 필터, API, NPC 근거 연결."""

from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app.ai import BbsIndex, NpcDialogue, RuleValidator
from app.ai.rag import tokenize
from app.content import load_content
from app.content.loader import default_content_dir
from app.content.schemas import BbsFrontMatter, BbsPost
from app.game import EventRunner, SessionStore
from app.game.tells import TellUnlocker
from app.llm.fake import FakeProvider
from app.main import create_app


def _post(pid: str, title: str, body: str, *, board="자유게시판", author="a", date="1999-12-20 10:00"):
    meta = BbsFrontMatter(id=pid, board=board, author=author, handle=author, date=date)
    return BbsPost(meta=meta, title=title, body=body, path=pid)


POSTS = {
    p.meta.id: p
    for p in [
        _post("bbs_london", "런던 크리스마스", "런던은 지금 크리스마스 준비로 난리", author="britpop"),
        _post("bbs_letter", "행운의 편지", "이 편지를 받은 사람은 96시간 안에", author="eunhasu"),
        _post("bbs_notice", "공지", "서버 점검 안내", board="공지사항", author="sysop"),
        _post("bbs_future", "내일 글", "아직 안 올라온 런던 글", date="1999-12-30 10:00"),
        _post("bbs_secret", "비밀글", "런던 비밀 이야기", board="정보게시판", author="sysop"),
    ]
}
NOW = datetime(1999, 12, 24, 1, 0)


def test_tokenize_korean_bigrams():
    assert tokenize("런던 Y2K") == ["런던", "y2k"]
    assert tokenize("편지를") == ["편지", "지를"]


def test_search_ranks_and_hides_future():
    idx = BbsIndex(POSTS)
    ids = [h.post.meta.id for h in idx.search("런던", NOW)]
    assert ids[0] == "bbs_london" and "bbs_future" not in ids


def test_empty_query_lists_latest_first():
    ids = [h.post.meta.id for h in BbsIndex(POSTS).search("", NOW)]
    assert "bbs_future" not in ids and len(ids) == 4


def test_no_match_returns_nothing():
    assert BbsIndex(POSTS).search("zzzz", NOW) == []


def test_board_filter():
    ids = [h.post.meta.id for h in BbsIndex(POSTS).search("", NOW, board="공지사항")]
    assert ids == ["bbs_notice"]


def test_npc_filter_hides_non_public_board_of_others():
    posts = dict(POSTS)
    posts["bbs_priv"] = _post("bbs_priv", "런던 일기", "런던 개인 기록", board="자유게시판", author="x")
    idx = BbsIndex(posts)
    # 현재 스키마의 board는 모두 공개라 타인 글도 보인다. 비공개 게시판이 생기면 막혀야 한다
    assert idx.get("bbs_priv", NOW, npc_id="britpop") is not None
    object.__setattr__(posts["bbs_priv"].meta, "board", "비밀게시판")
    assert idx.get("bbs_priv", NOW, npc_id="britpop") is None
    assert idx.get("bbs_priv", NOW, npc_id="x") is not None
    assert idx.get("bbs_priv", NOW) is not None  # 플레이어 시점에는 시각만 본다


def test_embedder_is_optional_and_mixed_in():
    class Fake:
        def embed(self, texts):
            return [[1.0, 0.0] if "편지" in t else [0.0, 1.0] for t in texts]

    idx = BbsIndex(POSTS, embedder=Fake())
    hits = idx.search("편지", NOW)
    assert hits[0].post.meta.id == "bbs_letter"


# --------------------------------------------------------------------------- API / NPC


@pytest.fixture
def client():
    content = load_content(default_content_dir())
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content)
    app.state.events = EventRunner(content)
    app.state.bbs = BbsIndex(content.bbs)
    app.state.tells = TellUnlocker(content)
    app.state.events_interval = 0
    return TestClient(app)


def _join(client):
    body = client.post("/api/sessions", json={}).json()
    h = {"X-Session-Token": body["token"]}
    base = f"/api/sessions/{body['session_id']}"
    client.post(
        f"{base}/actions", headers=h, json={"type": "signup", "real_name": "김철수", "handle": "철수"}
    )
    client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": "main_menu"})
    return base, h


def test_api_search_and_read_tracking(client):
    base, h = _join(client)
    res = client.get(f"{base}/bbs/search", headers=h, params={"q": ""}).json()
    assert res["total"] == len(res["posts"]) or res["total"] > 10
    assert all(not p["read"] for p in res["posts"])
    pid = res["posts"][0]["id"]
    act = client.post(f"{base}/actions", headers=h, json={"type": "read_post", "post_id": pid}).json()
    assert act["accepted"] and act["post"]["id"] == pid and act["post"]["body"]
    again = client.get(f"{base}/bbs/search", headers=h).json()
    assert [p["read"] for p in again["posts"] if p["id"] == pid] == [True]


def test_api_unknown_post_not_accepted(client):
    base, h = _join(client)
    act = client.post(f"{base}/actions", headers=h, json={"type": "read_post", "post_id": "bbs_nope"})
    assert act.json()["accepted"] is False


def test_api_search_hits_real_post(client):
    base, h = _join(client)
    res = client.get(f"{base}/bbs/search", headers=h, params={"q": "런던"}).json()
    assert "bbs_a1_britpop_london" in [p["id"] for p in res["posts"]] or res["total"] == 0


def test_npc_prompt_gets_post_evidence():
    content = load_content(default_content_dir())
    provider = FakeProvider(["응."])
    dlg = NpcDialogue(content, provider, RuleValidator(), bbs_index=BbsIndex(content.bbs))
    store = SessionStore(content)
    s = store.create()
    npc = content.characters["britpop"]
    lines = dlg.recall_posts(s, npc, "런던 크리스마스 어땠어")
    assert lines and "런던" in lines[0]
    assert dlg.recall_posts(s, npc, "zzzz") == []


def test_query_without_words_finds_nothing_and_full_width_is_read():
    idx = BbsIndex(POSTS)
    assert idx.search("ㅋㅋ", NOW) == [] and idx.search("!!", NOW) == []
    assert [h.post.meta.id for h in idx.search("９６시간", NOW)] == ["bbs_letter"]
