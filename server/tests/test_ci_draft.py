"""CI 초안(ci.draft.yml)이 깨지지 않았는지와 로컬 명령과 같은지 확인한다."""

from pathlib import Path

import yaml

DRAFT = Path(__file__).resolve().parents[1] / "ci.draft.yml"


def _runs(job: dict) -> list[str]:
    return [step["run"] for step in job["steps"] if "run" in step]


def test_ci_draft_parses_and_has_jobs() -> None:
    wf = yaml.safe_load(DRAFT.read_text(encoding="utf-8"))
    assert set(wf["jobs"]) == {"lint", "test", "content"}
    assert wf["defaults"]["run"]["working-directory"] == "server"


def test_ci_draft_commands() -> None:
    jobs = yaml.safe_load(DRAFT.read_text(encoding="utf-8"))["jobs"]
    assert "uv run ruff check ." in _runs(jobs["lint"])
    assert "uv run ruff format --check ." in _runs(jobs["lint"])
    assert "uv run pytest -q" in _runs(jobs["test"])
    assert "uv run python -m app.content ../content" in _runs(jobs["content"])
    # 의존성은 lock 그대로 설치한다
    for job in jobs.values():
        assert "uv sync --locked" in _runs(job)
