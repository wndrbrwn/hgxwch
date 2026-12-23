"""새벽세시 자료실 로그 열기 (3막). 비밀번호로 자료실을 연 뒤에만.

- 열면 본 것으로 기록하고(버릇 단서 requires_seen), 그 파일의 단서를 준다. 판정은 코드.
- 본문은 content/logs/<id>.log. 없는 파일은 summary 안에 인용된 대사(`화자: '…'`)만 보여준다.
  summary의 설명 문구는 내보내지 않는다 (설명하지 않는다).
"""

from __future__ import annotations

import re

from app.api.models import LogView, StoryClueStep
from app.content import ContentBundle
from app.content.checks import FILLER_PREFIX
from app.game import tells
from app.game.session import GameSession

ARCHIVE_OPEN = "dawn_archive_open"
_QUOTE = re.compile(r"([^\s:'.,+]+): '([^']+)'")


def _date_key(log_id: str) -> str:
    """log_971221_0115, log_f_980305 → '971221_0115', '980305'. 97~99년이라 문자열 순서가 날짜순."""
    return log_id.removeprefix(FILLER_PREFIX).removeprefix("log_")


def list_logs(content: ContentBundle, s: GameSession) -> list[str] | None:
    """열 수 있는 자료실 파일 id, 날짜순. 자료실이 닫혀 있으면 None."""
    if ARCHIVE_OPEN not in s.flags:
        return None
    ids = [
        f.id for a in content.acts.values() if a.dawn_archive for f in a.dawn_archive.files if f.count is None
    ]
    ids += [i for i in content.logs if i.startswith(FILLER_PREFIX)]
    return sorted(ids, key=_date_key)


def _opened(s: GameSession, log_id: str) -> None:
    """연 파일을 적고, 서로 다른 파일 수를 센다 (chatter/c_watched.yaml logs_opened)."""
    tells.see_log(s, log_id)
    s.counters["logs_opened"] = sum(x.startswith("log:") for x in s.seen)


def open_log(
    content: ContentBundle, s: GameSession, log_id: str
) -> tuple[LogView | None, list[StoryClueStep]]:
    if ARCHIVE_OPEN not in s.flags:
        return None, []
    file = next(
        (f for a in content.acts.values() if a.dawn_archive for f in a.dawn_archive.files if f.id == log_id),
        None,
    )
    if file is None and log_id.startswith(FILLER_PREFIX) and log_id in content.logs:
        _opened(s, log_id)  # 일상 로그: 단서 없음
        return LogView(id=log_id, lines=list(content.logs[log_id])), []
    if file is None or file.count is not None:  # 묶음 자리(log_filler)는 열 수 있는 파일이 아니다
        return None, []
    _opened(s, log_id)
    steps: list[StoryClueStep] = []
    if file.clue and file.clue not in s.clues:
        s.clues.add(file.clue)
        steps.append(StoryClueStep(event_id="open_log", clue_id=file.clue))
    body = content.logs.get(log_id)
    lines = list(body) if body else [f"{who}: {text}" for who, text in _QUOTE.findall(file.summary or "")]
    return LogView(id=log_id, lines=lines), steps
