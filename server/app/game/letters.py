"""받은 편지 본문 조립. 규칙의 작성자·출처·버릇은 내보내지 않는다 (content/rules/rules.yaml 서버 전용 필드).

- 번호는 편지 속 자리다. 버전에 없는 중간 번호는 빈 줄(text=None)로 둔다 (v2의 8~10번).
- 규칙 10번은 플레이어 흔적에서 만든다. 지운 문장이 없으면 말투를 본뜬 문장, 그것도 없으면 대체 문구.
- 지워진 줄(struck)은 `~~` 표시를 떼고 struck=True로 보낸다.
"""

from __future__ import annotations

from app.api.models import LetterLine, LetterView
from app.content import ContentBundle
from app.game.session import GameSession
from app.game.traces import PiiFilter, TraceSelector, style_mimic

_BLANK_RULE_10 = "…"


def _unstrike(text: str, no: int) -> str:
    t = text.strip().strip("~").strip()
    prefix = f"{no}."
    return t[len(prefix) :].strip() if t.startswith(prefix) else t


def build_letter(
    content: ContentBundle, s: GameSession, version: str, selector: TraceSelector | None = None
) -> LetterView | None:
    """받지 않은 버전이거나 없는 버전이면 None."""
    rules = content.rules
    ver = next((v for v in rules.versions if v.id == version), None)
    if ver is None or version not in s.letters:
        return None
    selector = selector or TraceSelector(PiiFilter())
    by_id = {r.id: r for r in rules.rules}
    present = {by_id[rid].no: by_id[rid] for rid in ver.rules if rid in by_id}
    struck = {x.no: x for x in rules.struck if x.no in ver.struck}
    last = max([*present, *struck], default=0)

    lines: list[LetterLine] = []
    for no in range(1, last + 1):
        if no in struck:
            lines.append(LetterLine(no=no, text=_unstrike(struck[no].text, no), struck=True))
        elif no in present:
            rule = present[no]
            text = rule.text
            if rule.generated:
                # 처음 펼친 때의 문장으로 굳힌다. 받은 편지는 다시 열어도 같은 글이다
                key = rule.id  # 같은 규칙은 다음 버전 편지에서도 같은 문장
                if key not in s.letter_lines:
                    mine = [c.text for c in s.chat_log if c.speaker == s.handle and c.channel == "room"]
                    s.letter_lines[key] = (
                        selector.for_rule10(s.traces, s.real_name)
                        or style_mimic(mine, s.real_name, selector.pii)
                        or rule.fallback_if_none
                        or _BLANK_RULE_10
                    )
                text = s.letter_lines[key]
            lines.append(LetterLine(no=no, text=text))
        else:
            lines.append(LetterLine(no=no, text=None))

    sender = ver.received.from_ or ""
    char = content.characters.get(sender)
    return LetterView(
        version=version,
        from_handle=char.handle if char else sender,
        received_at=ver.received.at or "",
        header=rules.header.strip(),
        lines=lines,
        footer=rules.footer.strip(),
        corruption=s.rule_state.letter_corruption,
    )
