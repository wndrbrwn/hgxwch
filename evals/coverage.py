"""써 둔 대답이 있는 말과 없어서 모델을 부르는 말을 센다 (무료 한도를 아끼려고). 모델은 부르지 않는다.

    python -m evals.coverage            # 대본에 나온 말 전부
    python -m evals.coverage --missing  # 써 둔 대답이 없는 말만
    python -m evals.coverage --show     # 모델 없이 실제로 나갈 대답까지 (사람이 읽고 어색한 것을 찾는다)
    python -m evals.coverage --show --lines 말.txt  # 대본 대신 '막|말' 한 줄씩 적은 파일

막마다 그 막의 단서를 모두 찾은 때와 하나도 못 찾은 때로 본다. 대답할 사람은 그 막에서 말하는 회원 모두다.
"""

from __future__ import annotations

import argparse
import sys
from collections import Counter
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))

from app.ai.dialogue import NpcDialogue  # noqa: E402
from app.ai.validator import RuleValidator  # noqa: E402
from app.ai.written import (  # noqa: E402
    chat_line,
    hurt_line,
    own_name_line,
    puzzled_line,
    real_name_line,
    unknown_line,
    written_line,
)
from app.content import ContentBundle, load_content  # noqa: E402
from app.game import SessionStore  # noqa: E402
from app.game.session import GameSession  # noqa: E402
from app.llm.fake import FakeProvider  # noqa: E402

NIGHT_ACTS = (1, 2, 3, 3, 4)  # 밤 순서 → 막


def seated(content: ContentBundle, act: int, *, found: bool) -> GameSession:
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    night = next(n.id for n in content.acts[f"act{act}"].all_nights)
    while s.night != night:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    if found:
        s.clues = {c.id for a in list(content.acts.values())[:act] for c in a.clues}
        s.events_done = {e.id for a in list(content.acts.values())[:act] for e in a.events}
    return s


def source_of(content: ContentBundle, s: GameSession, npc_id: str, text: str) -> str | None:
    """대답이 나오는 곳. 모델을 부르게 되면 None."""
    npc = content.characters[npc_id]
    for line in (hurt_line, puzzled_line, real_name_line, own_name_line, written_line, unknown_line, chat_line):
        if line(content, s, npc, text):
            return line.__name__
    return None


def answer(talk: NpcDialogue, content: ContentBundle, s: GameSession, npc_id: str, text: str) -> str:
    """모델 없이 나갈 대답. 써 둔 대답이 없어 어디에나 쓰는 말로 넘긴 것은 앞에 ?를 붙인다."""
    npc = content.characters[npc_id]
    for line in (hurt_line, puzzled_line, real_name_line, own_name_line, written_line, unknown_line, chat_line):
        said = line(content, s, npc, text)
        if said:
            return said
    return "? " + talk.fallback_line(npc, s, text)


def listed(path: Path) -> list[tuple[int, str]]:
    """'막|말' 파일. 빈 줄과 #은 건너뛴다."""
    rows = [r.strip() for r in path.read_text(encoding="utf-8").splitlines()]
    pairs = [r.split("|", 1) for r in rows if r and not r.startswith("#")]
    return [(int(act), text.strip()) for act, text in pairs]


def spoken(path: Path) -> list[tuple[int, str]]:
    """대본의 (막, 말). 밤 순서로 막을 정한다. 귓속말도 센다."""
    out: list[tuple[int, str]] = []
    nights = yaml.safe_load(path.read_text(encoding="utf-8")).get("nights", [])
    for act, night in zip(NIGHT_ACTS, nights, strict=False):
        for line in night.get("lines", []):
            text = line.get("say") or line.get("offline") or (line.get("text") if "whisper" in line else None)
            if isinstance(text, str):
                out.append((act, text))
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--missing", action="store_true")
    ap.add_argument("--show", action="store_true")
    ap.add_argument("--lines", type=Path)
    args = ap.parse_args(argv)
    content = load_content()
    cast = [c.id for c in content.characters.values() if c.uses_llm]
    seen: Counter[tuple[int, bool]] = Counter()
    talk = NpcDialogue(content, FakeProvider(), RuleValidator())  # 부르지 않는다. 대체 대사만 꺼내 쓴다
    if args.lines:
        lines = listed(args.lines)
    else:
        lines = sorted({x for p in (ROOT / "evals" / "playtests").glob("*.yaml") for x in spoken(p)})
    for act, text in lines:
        # 은하수는 4막에서만 마주 앉고, 출근중은 3막부터 연락이 없다
        names = [n for n in cast if (n != "eunhasu" if act < 4 else True) and (n != "chulgeun" or act < 3)]
        s = seated(content, act, found=True)
        none = [n for n in names if source_of(content, s, n, text) is None]
        seen[(act, len(none) * 2 <= len(names))] += 1
        if args.show and (none or not args.missing):
            print(f"{act}막 {text}")
            for n in names:
                print(f"    {content.characters[n].handle}: {answer(talk, content, s, n, text)}")
        elif args.missing and none:
            print(f"{act}막 {len(none)}/{len(names)} {text}")
    for act in range(1, 5):
        have, miss = seen[(act, True)], seen[(act, False)]
        if have + miss:
            print(f"{act}막: 절반 넘는 회원에게 써 둔 대답이 있는 말 {have}/{have + miss}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
