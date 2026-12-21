"""홈페이지 조회: 영역이 열려야 보이고, 비밀 게시판은 비밀번호로 열린 뒤에만. 본문은 렌더러 허용 목록 안."""

import re
from html.parser import HTMLParser

import pytest
from fastapi.testclient import TestClient

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import GameError, SessionStore
from app.game.homepage import page_area, read_page
from app.main import create_app


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def _session(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    s.connect()
    return s


def _pages(content):
    return [p for a in content.acts.values() if a.homepage for p in a.homepage.pages]


def test_unknown_or_unopened_homepage_is_not_found(content):
    s = _session(content)
    with pytest.raises(GameError) as e:
        read_page(content, s, "hp_index")
    assert e.value.code == "page_not_found"
    s.areas.add("homepage_galaxy")
    with pytest.raises(GameError) as e:
        read_page(content, s, "hp_nope")
    assert e.value.code == "page_not_found"


def test_secret_page_locked_until_its_area_opens(content):
    s = _session(content)
    s.areas.add("homepage_galaxy")
    with pytest.raises(GameError) as e:
        read_page(content, s, "hp_secret")
    assert e.value.code == "locked"
    s.areas.add(page_area("hp_secret"))
    html = read_page(content, s, "hp_secret")
    assert "1998-01-25" in html and "일곱 집을 찾아갔다. 전부 모른다고 했다." in html


def test_every_page_has_html_and_links_resolve(content):
    s = _session(content)
    s.areas |= {"homepage_galaxy", "homepage_secret"}
    ids = {p.id for p in _pages(content)}
    assert len(ids) >= 10
    for p in ids:
        html = read_page(content, s, p)
        for target in re.findall(r'href="hp:([\w-]+)"', html):
            assert target in ids, (p, target)


class _Tags(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.tags: set[str] = set()
        self.attrs: set[str] = set()

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag)
        self.attrs |= {a for a, _ in attrs}


# client/src/homepage/render.tsx 허용 목록과 같다
_TAGS = {
    "font",
    "center",
    "b",
    "i",
    "u",
    "br",
    "hr",
    "p",
    "div",
    "span",
    "blink",
    "marquee",
    "table",
    "tr",
    "td",
    "th",
    "img",
    "a",
    "bgsound",
}
_ATTRS = {
    "color",
    "size",
    "align",
    "width",
    "height",
    "border",
    "alt",
    "colspan",
    "rowspan",
    "valign",
    "src",
    "href",
    "loop",
}


def test_pages_stay_inside_renderer_allowlist_and_carry_no_notes(content):
    s = _session(content)
    s.areas |= {"homepage_galaxy", "homepage_secret"}
    for p in _pages(content):
        html = read_page(content, s, p.id)
        t = _Tags()
        t.feed(html)
        assert t.tags <= _TAGS, (p.id, t.tags - _TAGS)
        assert t.attrs <= _ATTRS, (p.id, t.attrs - _ATTRS)
        if p.notes:
            assert p.notes not in html
        # 2000년 이후 말, 진상 설명 금지어
        assert not re.search(r"상우|윤상우|물고기자리|스마트폰|와이파이|카톡", html), p.id


def test_cannot_move_to_homepage_before_address_known(content):
    s = _session(content)
    with pytest.raises(GameError) as e:
        s.move("homepage")
    assert e.value.code == "area_locked"
    s.areas.add("homepage_galaxy")
    s.move("homepage")
    assert s.screen == "homepage"


def test_api_homepage_404_then_200_then_secret_403():
    app = create_app()
    with TestClient(app) as client:
        body = client.post("/api/sessions", json={}).json()
        h = {"X-Session-Token": body["token"]}
        base = f"/api/sessions/{body['session_id']}"
        client.post(
            f"{base}/actions", headers=h, json={"type": "signup", "real_name": "김철수", "handle": "철수"}
        )
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": "main_menu"})
        res = client.get(f"{base}/homepage/hp_index", headers=h)
        assert res.status_code == 404
        app.state.sessions.get(body["session_id"], body["token"]).areas.add("homepage_galaxy")
        res = client.get(f"{base}/homepage/hp_index", headers=h)
        assert res.status_code == 200 and res.json()["page"] == "hp_index" and "~galaxy" in res.json()["html"]
        assert client.get(f"{base}/homepage/hp_secret", headers=h).status_code == 403
