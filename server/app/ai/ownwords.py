"""규칙 작성자의 버릇 단서가 남의 입에서 나오지 않게 한다.

편지 규칙의 작성자는 말버릇으로 찾는다 (rules.yaml tell: '필히', '아니였다면', '몇일', ※).
작은 모델은 편지나 최근 대화를 흉내 내다가 남의 버릇을 그대로 쓰고, 그러면 추리가 무너진다.
다시 생성하지 않고 표기만 고친다 (뜻은 그대로다).
"""

from __future__ import annotations

import re

# (남이 쓰면 안 되는 표기, 고친 표기, 그 버릇의 주인 npc_id). 주인이 None이면 지금 대화방의 누구도 쓰지 않는다
_TELLS: tuple[tuple[str, str, str | None], ...] = (
    ("몇일", "며칠", None),  # 물고기자리
    ("마십시요", "마십시오", None),  # 원래 편지
    ("필히", "꼭", "chulgeun"),
    ("아니였", "아니었", "byeolsatang"),
    ("※", "", "sysop"),
)
_SPACES = re.compile(r"[ \t]{2,}")


def keep_own_words(text: str, npc_id: str, heard: str = "") -> str:
    """heard(지금 들은 말)에 그 표기가 있으면 두고 본다. 그 낱말 얘기를 하는 중일 수 있다."""
    for mark, fixed, owner in _TELLS:
        if owner != npc_id and mark in text and mark not in heard:
            text = _SPACES.sub(" ", text.replace(mark, fixed)).strip()
    return text
