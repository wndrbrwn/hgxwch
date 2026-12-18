"""content 검사 보고: `uv run python -m app.content [content 경로]`."""

import sys
from pathlib import Path

from app.content.loader import validate_content


def main() -> int:
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    _, report = validate_content(root)
    print(report.render())
    return 0 if report.ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
