"""홈페이지 페이지 조회. 열림 판정은 코드만 한다.

- 홈페이지 영역(`homepage.id`, 예: homepage_galaxy)이 열리지 않았으면 주소를 모르는 것으로 보고 없는 페이지다.
- 비밀번호가 걸린 페이지는 그 영역(hp_secret → homepage_secret)이 열려야 보인다. 아니면 잠김.
- 본문은 content/homepage/<page>.html. 비밀글(posts)은 콘텐츠 YAML이 기준이라 서버가 덧붙인다.
- 개발 메모(notes)는 보내지 않는다.
"""

from __future__ import annotations

from html import escape

from app.content import ContentBundle
from app.content.schemas import HomepagePage as PageSpec
from app.game import guestbook
from app.game.session import GameError, GameSession


def page_area(page_id: str) -> str:
    """hp_secret → homepage_secret (비밀번호 퍼즐의 target·열리는 영역 이름)."""
    return "homepage_" + page_id.removeprefix("hp_")


def _find(content: ContentBundle, page_id: str) -> tuple[str, PageSpec] | None:
    for act in content.acts.values():
        hp = act.homepage
        if hp is None:
            continue
        for p in hp.pages:
            if p.id == page_id:
                return hp.id, p
    return None


def homepage_area_ids(content: ContentBundle) -> set[str]:
    return {a.homepage.id for a in content.acts.values() if a.homepage is not None}


def read_page(content: ContentBundle, s: GameSession, page_id: str) -> str:
    """페이지 HTML. 없으면 GameError('page_not_found'), 잠겼으면 GameError('locked')."""
    found = _find(content, page_id)
    if found is None:
        raise GameError("page_not_found")
    area, spec = found
    if area not in s.areas:
        raise GameError("page_not_found")
    if spec.password is not None and page_area(page_id) not in s.areas:
        raise GameError("locked")
    path = content.root / "homepage" / f"{page_id}.html"
    try:
        html = path.read_text(encoding="utf-8").strip()
    except FileNotFoundError as e:
        raise GameError("page_not_found") from e
    for post in spec.posts:
        html += f"<p>{escape(post.date)}<br>{escape(post.text)}</p>"
    if page_id == guestbook.PAGE and content.guestbook is not None:
        html = guestbook.fill(s, content.guestbook, html)
    return html
