"""content/ 로더.

서버 시작 시 content/ 전체를 읽어 스키마로 검사하고(schemas.py), id 참조를 확인한다(checks.py).
오류가 하나라도 있으면 ContentError로 시작을 막는다 (architecture.md 5.3.2).
경고는 시작을 막지 않고 보고만 한다.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

import yaml
from pydantic import BaseModel, ValidationError

from app.content.schemas import (
    Act,
    BbsFrontMatter,
    BbsPost,
    Character,
    ChatterFile,
    ChatterThread,
    Common,
    Difficulty,
    FallbackLines,
    GuestbookReplies,
    LeakTerms,
    MemoFile,
    MemoLine,
    RulesFile,
    SmallTalk,
    Truth,
)

Severity = Literal["error", "warning"]


class _Yaml12Loader(yaml.SafeLoader):
    """YAML 1.2처럼 true/false만 불리언으로 읽는다.

    PyYAML(YAML 1.1)은 on/off/yes/no를 불리언으로 읽어서 content의 `no:`(규칙 번호),
    `on:`(트리거) 키가 False/True가 된다.
    """


_Yaml12Loader.yaml_implicit_resolvers = {
    first: [(tag, regexp) for tag, regexp in resolvers if tag != "tag:yaml.org,2002:bool"]
    for first, resolvers in yaml.SafeLoader.yaml_implicit_resolvers.items()
}
for _ch in "tTfF":
    _Yaml12Loader.add_implicit_resolver(
        "tag:yaml.org,2002:bool", re.compile(r"^(?:true|True|TRUE|false|False|FALSE)$"), [_ch]
    )


def yaml_load(text: str) -> Any:
    return yaml.load(text, Loader=_Yaml12Loader)  # noqa: S506 - SafeLoader 기반


@dataclass(frozen=True)
class Issue:
    severity: Severity
    code: str
    where: str
    message: str

    def __str__(self) -> str:
        return f"[{self.severity}] {self.code} @ {self.where}: {self.message}"


@dataclass
class Report:
    issues: list[Issue] = field(default_factory=list)

    def error(self, code: str, where: str, message: str) -> None:
        self.issues.append(Issue("error", code, where, message))

    def warning(self, code: str, where: str, message: str) -> None:
        self.issues.append(Issue("warning", code, where, message))

    @property
    def errors(self) -> list[Issue]:
        return [i for i in self.issues if i.severity == "error"]

    @property
    def warnings(self) -> list[Issue]:
        return [i for i in self.issues if i.severity == "warning"]

    @property
    def ok(self) -> bool:
        return not self.errors

    def render(self) -> str:
        lines = [f"오류 {len(self.errors)}개, 경고 {len(self.warnings)}개"]
        lines += [str(i) for i in self.errors]
        lines += [str(i) for i in self.warnings]
        return "\n".join(lines)


class ContentError(Exception):
    def __init__(self, report: Report) -> None:
        self.report = report
        super().__init__(report.render())


@dataclass
class ContentBundle:
    root: Path
    truth: Truth
    rules: RulesFile
    difficulty: Difficulty
    common: Common
    characters: dict[str, Character]
    acts: dict[str, Act]
    fallback: dict[str, FallbackLines]
    bbs: dict[str, BbsPost]
    leak_terms: LeakTerms = field(default_factory=LeakTerms)
    # 새벽세시 자료실 로그 본문 (logs/<id>.log). id → 줄 목록. 없으면 archive가 summary 인용으로 대신한다
    logs: dict[str, list[str]] = field(default_factory=dict)
    # 대화방 수다 줄기 (chatter/*.yaml). 파일 이름 순, 적힌 순서대로
    chatter: list[ChatterThread] = field(default_factory=list)
    memo: list[MemoLine] = field(default_factory=list)  # 할 일 종이 (config/memo.yaml), 적힌 순서대로
    guestbook: GuestbookReplies | None = None  # 방명록 답글 (config/guestbook.yaml)
    # 잡담 대사 (smalltalk.yaml). npc_id → 주제 → 문장
    smalltalk: dict[str, dict[str, list[str]]] = field(default_factory=dict)


def default_content_dir() -> Path:
    """CONTENT_DIR 환경변수, 없으면 저장소 루트의 content/."""
    env = os.environ.get("CONTENT_DIR")
    if env:
        return Path(env)
    return Path(__file__).resolve().parents[3] / "content"


# ----------------------------------------------------------------------------- 파일 읽기


def _rel(root: Path, path: Path) -> str:
    try:
        return str(path.relative_to(root))
    except ValueError:
        return str(path)


def _read_yaml(root: Path, path: Path, report: Report) -> Any:
    try:
        with path.open(encoding="utf-8") as f:
            return yaml_load(f.read())
    except FileNotFoundError:
        report.error("file_missing", _rel(root, path), "파일이 없음")
    except yaml.YAMLError as e:
        report.error("yaml_syntax", _rel(root, path), str(e).replace("\n", " "))
    return None


def _parse[M: BaseModel](model: type[M], data: Any, where: str, report: Report) -> M | None:
    if data is None:
        return None
    try:
        return model.model_validate(data)
    except ValidationError as e:
        for err in e.errors():
            loc = ".".join(str(p) for p in err["loc"])
            report.error("schema", f"{where}:{loc}" if loc else where, err["msg"])
    return None


def _split_front_matter(text: str) -> tuple[str, str] | None:
    if not text.startswith("---\n"):
        return None
    end = text.find("\n---\n", 4)
    if end < 0:
        return None
    return text[4:end], text[end + 5 :]


def _load_bbs_post(root: Path, path: Path, report: Report) -> BbsPost | None:
    where = _rel(root, path)
    parts = _split_front_matter(path.read_text(encoding="utf-8"))
    if parts is None:
        report.error("bbs_front_matter", where, "--- 로 감싼 front matter가 없음")
        return None
    raw_meta, body = parts
    try:
        meta_data = yaml_load(raw_meta)
    except yaml.YAMLError as e:
        report.error("yaml_syntax", where, str(e).replace("\n", " "))
        return None
    meta = _parse(BbsFrontMatter, meta_data, where, report)
    if meta is None:
        return None
    body = body.lstrip("\n")
    first, _, rest = body.partition("\n")
    if not first.startswith("제목 : "):
        report.error("bbs_title", where, "본문 첫 줄은 '제목 : ...' 이어야 함")
        return None
    if meta.id != path.stem:
        report.error("bbs_id_filename", where, f"front matter id {meta.id!r}와 파일 이름이 다름")
    return BbsPost(meta=meta, title=first.removeprefix("제목 : ").strip(), body=rest.strip("\n"), path=where)


# ----------------------------------------------------------------------------- 진입점


def validate_content(root: Path | None = None) -> tuple[ContentBundle | None, Report]:
    """content/를 읽고 검사한다. 오류가 있으면 bundle은 None."""
    from app.content.checks import run_checks

    root = Path(root) if root else default_content_dir()
    report = Report()

    def load[M: BaseModel](model: type[M], rel: str) -> M | None:
        path = root / rel
        return _parse(model, _read_yaml(root, path, report), rel, report)

    truth = load(Truth, "facts/truth.yaml")
    rules = load(RulesFile, "rules/rules.yaml")
    difficulty = load(Difficulty, "config/difficulty.yaml")
    common = load(Common, "acts/common.yaml")
    # 없어도 되는 파일 (검증기 보강용)
    leak_rel = "config/leak_terms.yaml"
    leak_terms = load(LeakTerms, leak_rel) if (root / leak_rel).exists() else None
    memo_rel = "config/memo.yaml"
    memo = load(MemoFile, memo_rel) if (root / memo_rel).exists() else None

    guest_rel = "config/guestbook.yaml"
    guestbook = load(GuestbookReplies, guest_rel) if (root / guest_rel).exists() else None

    characters: dict[str, Character] = {}
    for path in sorted((root / "characters").glob("*.yaml")):
        rel = _rel(root, path)
        ch = _parse(Character, _read_yaml(root, path, report), rel, report)
        if ch is None:
            continue
        if ch.id != path.stem:
            report.error("character_id_filename", rel, f"id {ch.id!r}와 파일 이름이 다름")
        if ch.id in characters:
            report.error("duplicate_id", rel, f"인물 id 중복: {ch.id}")
        characters[ch.id] = ch

    acts: dict[str, Act] = {}
    for path in sorted((root / "acts").glob("act*.yaml")):
        rel = _rel(root, path)
        act = _parse(Act, _read_yaml(root, path, report), rel, report)
        if act is None:
            continue
        if act.id != path.stem:
            report.error("act_id_filename", rel, f"id {act.id!r}와 파일 이름이 다름")
        acts[act.id] = act

    smalltalk = SmallTalk()
    path = root / "smalltalk.yaml"
    if path.exists():
        data = _read_yaml(root, path, report)
        smalltalk = _parse(SmallTalk, {"by_npc": data or {}}, _rel(root, path), report) or smalltalk
    fallback: dict[str, FallbackLines] = {}
    for path in sorted((root / "fallback").glob("*.yaml")):
        rel = _rel(root, path)
        data = _read_yaml(root, path, report)
        if data is not None:
            fb = _parse(FallbackLines, {"by_npc": data}, rel, report)
            if fb is not None:
                fallback[path.stem] = fb

    chatter: list[ChatterThread] = []
    for path in sorted((root / "chatter").glob("*.yaml")):
        rel = _rel(root, path)
        cf = _parse(ChatterFile, _read_yaml(root, path, report), rel, report)
        if cf is not None:
            chatter += cf.threads

    bbs: dict[str, BbsPost] = {}
    for path in sorted((root / "bbs").rglob("*.md")):
        post = _load_bbs_post(root, path, report)
        if post is None:
            continue
        if post.meta.id in bbs:
            report.error("duplicate_id", post.path, f"게시글 id 중복: {post.meta.id}")
        bbs[post.meta.id] = post

    logs: dict[str, list[str]] = {}
    for path in sorted((root / "logs").rglob("*.log")):
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError) as e:
            report.error("read_error", _rel(root, path), str(e))
            continue
        lines = [line.rstrip() for line in text.splitlines() if line.strip()]
        if not lines:
            report.error("log_empty", _rel(root, path), "빈 로그 파일")
            continue
        if path.stem in logs:
            report.error("duplicate_id", _rel(root, path), f"로그 id 중복: {path.stem}")
        logs[path.stem] = lines

    if truth is None or rules is None or difficulty is None or common is None or not report.ok:
        # 핵심 파일이 깨졌으면 참조 검사는 의미가 없다
        return None, report

    bundle = ContentBundle(
        root=root,
        truth=truth,
        rules=rules,
        difficulty=difficulty,
        common=common,
        characters=characters,
        acts=acts,
        fallback=fallback,
        smalltalk=smalltalk.by_npc,
        bbs=bbs,
        leak_terms=leak_terms or LeakTerms(),
        logs=logs,
        chatter=chatter,
        memo=memo.items if memo else [],
        guestbook=guestbook,
    )
    run_checks(bundle, report)
    return (bundle if report.ok else None), report


def load_content(root: Path | None = None) -> ContentBundle:
    """서버 시작용. 오류가 있으면 ContentError."""
    bundle, report = validate_content(root)
    if bundle is None:
        raise ContentError(report)
    return bundle
