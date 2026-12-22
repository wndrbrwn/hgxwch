"""비밀번호 퍼즐 판정 (비밀 게시판, 새벽세시 자료실). 판정은 코드만, LLM은 관여하지 않는다.

- 홈페이지 비밀 게시판: 이벤트 `when: {on: <target>_password, value}`와 정확히 같을 때 연다.
- 새벽세시 자료실: 자료실 영역이 열린 뒤에만 `dawn_archive.password`로 연다.
- 선행 영역이 열리지 않았으면 맞는 비밀번호여도 거절한다 (주소를 알기 전에 찍어서 열 수 없다).
"""

from __future__ import annotations

from app.api.models import SseEvent
from app.content import ContentBundle
from app.game.events import EventRunner
from app.game.session import GameSession
from app.textnorm import nfkc

# 대상 → 먼저 열려 있어야 하는 영역
_REQUIRES = {"homepage_secret": "homepage_galaxy", "dawn_archive": "dawn_archive"}


class PuzzleJudge:
    def __init__(self, content: ContentBundle, runner: EventRunner) -> None:
        self._content = content
        self._runner = runner

    def submit(self, s: GameSession, target: str, value: str) -> tuple[bool, list[SseEvent]]:
        """(accepted, events). 틀리면 (False, []), 상태는 틀린 횟수만 늘어난다."""
        need = _REQUIRES.get(target)
        if need is None or need not in s.areas:
            return False, []
        if f"{target}_open" in s.flags or (target != need and target in s.areas):  # 이미 열었다
            return True, []
        value = nfkc(value).strip()  # 한글 입력기의 전각 숫자(１００４)도 같은 답으로 본다
        if target == "dawn_archive":
            ok = self._archive_password() == value
            if ok:
                s.flags.add(f"{target}_open")
                return True, []
        else:
            events = self._runner.trigger(s, f"{target}_password", value)
            if events:
                return True, events
        s.wrong_passwords[target] = s.wrong_passwords.get(target, 0) + 1
        return False, []

    def _archive_password(self) -> str | None:
        for act in self._content.acts.values():
            if act.dawn_archive is not None:
                return act.dawn_archive.password
        return None
