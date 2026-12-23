"""게시판 RAG: 한글 bigram BM25 키워드 검색 + 권한 필터.

- 외부 의존성 없음 (비용 0원). 의미 검색은 `Embedder`를 꽂으면 점수에 섞이고, 기본은 꺼져 있다.
- 권한 필터는 코드가 정한다. 플레이어는 게임 시각 이전 글, NPC는 거기에 더해
  공개 게시판 글 또는 자기가 쓴 글만 대상이다 (LLM은 관여하지 않는다).
- 검색 결과는 공개된 글 본문뿐이라 NPC 프롬프트에 넣어도 진상이 새지 않는다.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from app.content.schemas import BbsPost
from app.game import usage
from app.textnorm import nfkc

PUBLIC_BOARDS = frozenset({"자유게시판", "공지사항", "정보게시판"})
_TOKEN = re.compile(r"[0-9a-z]+|[가-힣]+")
_K1 = 1.5
_B = 0.75
_TITLE_BOOST = 2  # 제목 토큰은 본문보다 가중


class Embedder(Protocol):
    """선택 사항. 의미 검색용. 주입하지 않으면 키워드 검색만 쓴다."""

    def embed(self, texts: list[str]) -> list[list[float]]: ...


def tokenize(text: str) -> list[str]:
    """영문·숫자는 단어, 한글은 2글자 조각(1글자 단어는 그대로)."""
    out: list[str] = []
    for m in _TOKEN.findall(text.lower()):
        if m[0].isascii():
            out.append(m)
        elif len(m) == 1:
            out.append(m)
        else:
            out += [m[i : i + 2] for i in range(len(m) - 1)]
    return out


def post_time(post: BbsPost) -> datetime:
    return datetime.strptime(post.meta.date, "%Y-%m-%d %H:%M")


_REPLY_AT = re.compile(r"\((\d\d)/(\d\d) (\d\d):(\d\d)\)\s*$")
_REPLIES = "[꼬리말]"


def body_at(post: BbsPost, now: datetime) -> str:
    """now에 보이는 본문. 아직 달리지 않은 꼬리말은 뺀다 (글은 23:00에 읽는데 23:30 꼬리말이 보이지 않게)."""
    head, mark, tail = post.body.partition(_REPLIES)
    if not mark:
        return post.body
    wrote = post_time(post)
    kept = []
    for line in tail.split("\n"):
        m = _REPLY_AT.search(line)
        if m:
            month, day, hour, minute = map(int, m.groups())
            at = datetime(wrote.year + (month < wrote.month), month, day, hour, minute)  # 해를 넘긴 꼬리말
            if at > now:
                continue
        kept.append(line)
    if not any(line.strip() for line in kept):  # 아직 아무도 안 달았다
        return head.rstrip().removesuffix("---").rstrip()
    return head + mark + "\n".join(kept)


@dataclass(frozen=True)
class Hit:
    post: BbsPost
    score: float


class BbsIndex:
    def __init__(self, posts: dict[str, BbsPost], embedder: Embedder | None = None) -> None:
        self._posts = posts
        self._embedder = embedder
        self._tf: dict[str, Counter[str]] = {}
        self._len: dict[str, int] = {}
        df: Counter[str] = Counter()
        for pid, p in posts.items():
            toks = tokenize(p.title) * _TITLE_BOOST + tokenize(p.body)
            c = Counter(toks)
            self._tf[pid] = c
            self._len[pid] = len(toks)
            df.update(c.keys())
        n = max(len(posts), 1)
        self._avg = (sum(self._len.values()) / n) or 1.0
        self._idf = {t: math.log(1 + (n - d + 0.5) / (d + 0.5)) for t, d in df.items()}
        self._vecs: dict[str, list[float]] | None = None
        if embedder and posts:
            ids = list(posts)
            vecs = embedder.embed([f"{posts[i].title}\n{posts[i].body}" for i in ids])
            self._vecs = dict(zip(ids, vecs, strict=True))

    # ------------------------------------------------------------------ 권한

    def visible(self, now: datetime, npc_id: str | None = None) -> list[BbsPost]:
        """now 이전에 올라온 글. npc_id가 있으면 공개 게시판 글 또는 그 NPC가 쓴 글만."""
        out = []
        for p in self._posts.values():
            if post_time(p) > now:
                continue
            if npc_id is not None and p.meta.board not in PUBLIC_BOARDS and p.meta.author != npc_id:
                continue
            if npc_id is not None and usage.has_slots(p.body):
                continue  # 플레이어의 숫자가 들어가는 글이다. 빈칸째로 모델에 주지 않는다
            out.append(p)
        return out

    def get(self, post_id: str, now: datetime, npc_id: str | None = None) -> BbsPost | None:
        p = self._posts.get(post_id)
        return p if p is not None and p in self.visible(now, npc_id) else None

    # ------------------------------------------------------------------ 검색

    def _bm25(self, post: BbsPost, q: list[str], now: datetime) -> float:
        pid = post.meta.id
        tf, ln = self._tf[pid], self._len[pid]
        body = body_at(post, now)
        if body != post.body:  # 아직 달리지 않은 꼬리말의 낱말로는 걸리지 않는다
            tf = Counter(tokenize(post.title) * _TITLE_BOOST + tokenize(body))
            ln = tf.total()
        s = 0.0
        for t in set(q):
            f = tf.get(t, 0)
            if f:
                s += self._idf[t] * f * (_K1 + 1) / (f + _K1 * (1 - _B + _B * ln / self._avg))
        return s

    def _semantic(self, pid: str, qvec: list[float]) -> float:
        assert self._vecs is not None
        v = self._vecs[pid]
        na = math.sqrt(sum(x * x for x in v)) or 1.0
        nb = math.sqrt(sum(x * x for x in qvec)) or 1.0
        return sum(a * b for a, b in zip(v, qvec, strict=True)) / (na * nb)

    def search(
        self,
        query: str,
        now: datetime,
        *,
        npc_id: str | None = None,
        board: str | None = None,
        limit: int | None = None,
    ) -> list[Hit]:
        """query가 비면 최신 글 순. 있으면 점수 순 (점수 0은 제외).

        'ㅋㅋ'처럼 찾을 낱말이 없으면 결과도 없다.
        """
        cands = [p for p in self.visible(now, npc_id) if board is None or p.meta.board == board]
        q = tokenize(nfkc(query))
        if not q and query.strip():
            return []
        if not q:
            hits = [Hit(p, 0.0) for p in sorted(cands, key=post_time, reverse=True)]
            return hits[:limit]
        qvec = self._embedder.embed([query])[0] if self._embedder and self._vecs else None
        scored: list[Hit] = []
        for p in cands:
            s = self._bm25(p, q, now)
            if qvec is not None:
                s += self._semantic(p.meta.id, qvec)
            if s > 0:
                scored.append(Hit(p, s))
        scored.sort(key=lambda h: (-h.score, -post_time(h.post).timestamp()))
        return scored[:limit]
