"""진행 상황을 암호화한 덩어리로 만들어 플레이어 브라우저에 맡긴다.

무료 서버는 쉬면 꺼지고 메모리 세션이 사라진다. 서버에는 아무것도 남기지 않고, 브라우저는 내용을 읽지 못한다.
- 열쇠는 `SESSION_SEAL_KEY`(긴 무작위 문자열)에서 만든다. 없으면 이 기능은 꺼진다.
- AES-GCM이라 한 글자라도 고치면 열리지 않는다. 열쇠를 바꾸면 예전 덩어리는 모두 못 쓴다.
- 토큰도 안에 들어 있어서, 덩어리를 가진 사람이 곧 그 판의 주인이다.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import logging
import os
import struct
import time
import zlib
from collections.abc import Callable, Mapping
from typing import TYPE_CHECKING, Any

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.game.persist import VERSION, dumps, loads

if TYPE_CHECKING:
    from app.game.session import GameSession

log = logging.getLogger("hgxwch.seal")

KEY_MIN = 32
NONCE = 12
MAX_BLOB = 512 * 1024  # 받는 덩어리의 글자 수 상한
MAX_BODY = 8 * 1024 * 1024  # 풀었을 때의 상한
_AAD = b"hgxwch-session"


class SessionSealer:
    def __init__(
        self, secret: str, *, ttl_sec: float = 30 * 86400, now: Callable[[], float] = time.time
    ) -> None:
        if len(secret) < KEY_MIN:
            raise ValueError(f"SESSION_SEAL_KEY는 {KEY_MIN}자 이상이어야 한다")
        self._box = AESGCM(hashlib.sha256(secret.encode()).digest())
        self.ttl_sec = ttl_sec
        self._now = now

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> SessionSealer | None:
        src = os.environ if env is None else env
        secret = src.get("SESSION_SEAL_KEY", "").strip()
        if not secret:
            return None
        return cls(secret, ttl_sec=float(src.get("SESSION_SEAL_DAYS", "30")) * 86400)

    def seal(self, s: GameSession) -> str | None:
        """가입 전이거나 엔딩을 본 판은 이어 갈 것이 없어 None."""
        if s.real_name is None or s.ending is not None:
            return None
        head = struct.pack(">Bd", VERSION, self._now())
        nonce = os.urandom(NONCE)
        sealed = self._box.encrypt(nonce, head + zlib.compress(dumps(s).encode(), 6), _AAD)
        return base64.urlsafe_b64encode(nonce + sealed).decode()

    def unseal(self, blob: str, new_clock: Callable[[], Any]) -> GameSession | None:
        """열 수 없거나 오래됐거나 자료형이 바뀌었으면 None. 내용은 로그에 남기지 않는다."""
        if len(blob) > MAX_BLOB:
            return None
        try:
            raw = base64.b64decode(blob.encode("ascii"), altchars=b"-_", validate=True)
            plain = self._box.decrypt(raw[:NONCE], raw[NONCE:], _AAD)
        except (InvalidTag, ValueError, binascii.Error):  # 고쳤거나, 열쇠가 바뀌었거나, 우리 것이 아니다
            return None
        size = struct.calcsize(">Bd")
        version, at = struct.unpack(">Bd", plain[:size])
        if version != VERSION or (self.ttl_sec > 0 and self._now() - at > self.ttl_sec):
            return None
        try:
            opener = zlib.decompressobj()
            body = opener.decompress(plain[size:], MAX_BODY)
            if opener.unconsumed_tail:
                return None
            return loads(body.decode(), new_clock)
        except Exception as err:  # 콘텐츠나 자료형이 바뀐 옛 덩어리
            log.warning("맡긴 진행을 읽을 수 없다 (%s)", type(err).__name__)
            return None
