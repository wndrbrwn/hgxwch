"""content 스키마·로더 테스트.

- 샘플 content(tests/fixtures/content_min)는 오류 없이 통과해야 한다
- 실제 content/는 알려진 문제 목록 외의 오류가 없어야 한다
- 샘플을 하나씩 망가뜨려 각 검사가 실제로 잡는지 확인한다
"""

from __future__ import annotations

import shutil
from collections.abc import Callable
from pathlib import Path

import pytest
import yaml

from app.content import ContentError, load_content, validate_content
from app.content.loader import default_content_dir, yaml_load

FIXTURE = Path(__file__).parent / "fixtures" / "content_min"

# 실제 content에 있는 알려진 오류. content는 사람이 고친다(에이전트는 고치지 않음).
# 고쳐지면 이 목록에서 빼야 테스트가 통과한다 → 목록이 항상 현재 상태를 반영한다.
KNOWN_REAL_CONTENT_ERRORS: set[tuple[str, str]] = set()  # 현재 알려진 오류 없음


# ----------------------------------------------------------------------------- 도우미


@pytest.fixture
def content(tmp_path: Path) -> Path:
    dst = tmp_path / "content"
    shutil.copytree(FIXTURE, dst)
    return dst


def edit_yaml(root: Path, rel: str, fn: Callable[[dict], None]) -> None:
    path = root / rel
    data = yaml_load(path.read_text(encoding="utf-8"))
    fn(data)
    path.write_text(yaml.safe_dump(data, allow_unicode=True, sort_keys=False), encoding="utf-8")


def codes(root: Path, severity: str = "error") -> list[tuple[str, str]]:
    _, report = validate_content(root)
    return [(i.code, i.message) for i in report.issues if i.severity == severity]


def has(root: Path, code: str, text: str = "", severity: str = "error") -> bool:
    return any(c == code and text in m for c, m in codes(root, severity))


# ----------------------------------------------------------------------------- 정상


def test_sample_content_passes() -> None:
    bundle, report = validate_content(FIXTURE)
    assert report.ok, report.render()
    assert bundle is not None
    assert set(bundle.characters) == {"npc_a", "script_x"}
    assert bundle.characters["npc_a"].uses_llm
    assert not bundle.characters["script_x"].uses_llm
    assert bundle.bbs["bbs_t_morning"].title == "좋은 아침이오"
    assert bundle.rules.versions[0].received.from_ == "script_x"


def test_sample_has_no_grammar_warnings() -> None:
    _, report = validate_content(FIXTURE)
    assert not {i.code for i in report.warnings if i.code.startswith("undocumented_")}


def test_load_content_returns_bundle() -> None:
    assert load_content(FIXTURE).acts["act1"].title == "시험 막"


def test_real_content_has_only_known_errors() -> None:
    _, report = validate_content(default_content_dir())
    found = {(i.code, i.where) for i in report.errors}
    assert found == KNOWN_REAL_CONTENT_ERRORS, report.render()


def test_real_content_all_files_match_schema() -> None:
    _, report = validate_content(default_content_dir())
    assert not [i for i in report.errors if i.code in ("schema", "yaml_syntax")], report.render()


# ----------------------------------------------------------------------------- YAML 1.2


def test_yaml_on_no_keys_stay_strings() -> None:
    data = yaml_load("no: 1\non: game_start\nyes: off\nflag: true\n")
    assert data == {"no": 1, "on": "game_start", "yes": "off", "flag": True}


# ----------------------------------------------------------------------------- 오류를 잡는지


def test_load_content_raises_on_error(content: Path) -> None:
    edit_yaml(
        content, "acts/act1.yaml", lambda d: d["events"][0]["effects"].append({"unlock_clue": "c_nope"})
    )
    with pytest.raises(ContentError) as e:
        load_content(content)
    assert "c_nope" in str(e.value)


@pytest.mark.parametrize(
    ("kind", "effect"),
    [
        ("clue", {"unlock_clue": "c_nope"}),
        ("event", {"trigger": "ev_nope"}),
        ("version", {"give_letter": "v9"}),
        ("npc", {"trust": {"npc": "ghost", "delta": 1}}),
    ],
)
def test_missing_ref_in_effect(content: Path, kind: str, effect: dict) -> None:
    edit_yaml(content, "acts/act1.yaml", lambda d: d["events"][0]["effects"].append(effect))
    assert has(content, "ref_missing", f"정의되지 않은 {kind}")


def test_missing_fact_in_knows(content: Path) -> None:
    edit_yaml(content, "characters/npc_a.yaml", lambda d: d["knows"].append("f_nope"))
    assert has(content, "ref_missing", "f_nope")


def test_missing_secret_in_event(content: Path) -> None:
    edit_yaml(content, "acts/act1.yaml", lambda d: d["events"][2].update(secret="s_nope"))
    assert has(content, "ref_missing", "s_nope")


def test_missing_rule_in_version(content: Path) -> None:
    edit_yaml(content, "rules/rules.yaml", lambda d: d["versions"][1]["rules"].append("r9"))
    assert has(content, "ref_missing", "r9")


def test_topic_outside_act_scope(content: Path) -> None:
    def fn(d: dict) -> None:
        d["events"][1]["when"]["all"][2]["topic_asked"]["topic"] = "mod222"

    edit_yaml(content, "acts/act1.yaml", fn)
    assert has(content, "ref_missing", "topic: mod222")


def test_nested_condition_ref(content: Path) -> None:
    edit_yaml(
        content,
        "acts/act1.yaml",
        lambda d: d["clues"][1].update(unlock_when={"any": [{"not": {"clue": "c_deep"}}]}),
    )
    assert has(content, "ref_missing", "c_deep")


def test_duplicate_clue_id(content: Path) -> None:
    edit_yaml(
        content,
        "acts/act1.yaml",
        lambda d: d["clues"].append({"id": "c_react_a", "name": "x", "description": "x"}),
    )
    assert has(content, "duplicate_id", "c_react_a")


def test_unknown_effect_key_is_error(content: Path) -> None:
    edit_yaml(
        content, "acts/act1.yaml", lambda d: d["events"][0]["effects"].append({"unlock_clu": "c_letter"})
    )
    assert has(content, "unknown_effect_key", "unlock_clu")


def test_unknown_step_key_is_error(content: Path) -> None:
    edit_yaml(content, "acts/act1.yaml", lambda d: d["events"][0]["sequence"].append({"sytem_msg": "x"}))
    assert has(content, "unknown_step_key", "sytem_msg")


def test_undocumented_effect_key_is_warning(content: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.content import grammar

    monkeypatch.setattr(grammar, "EXTENDED_EFFECTS", frozenset({"new_effect"}))
    edit_yaml(content, "acts/act1.yaml", lambda d: d["events"][0]["effects"].append({"new_effect": 96}))
    assert codes(content) == []
    assert has(content, "undocumented_effect_key", "new_effect", severity="warning")


def test_undocumented_condition_key_is_warning(content: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.content import grammar

    monkeypatch.setattr(grammar, "EXTENDED_CONDITIONS", frozenset({"new_cond"}))
    edit_yaml(content, "acts/act1.yaml", lambda d: d["act_complete_when"]["all"].append({"new_cond": 1}))
    assert has(content, "undocumented_condition_key", "new_cond", severity="warning")


def test_real_content_uses_only_documented_grammar() -> None:
    _, report = validate_content(default_content_dir())
    assert not [i for i in report.warnings if i.code.startswith("undocumented_")]


def test_unknown_field_rejected(content: Path) -> None:
    edit_yaml(content, "characters/npc_a.yaml", lambda d: d.update(nickname="x"))
    assert has(content, "schema", "Extra inputs")


def test_bad_time_format(content: Path) -> None:
    edit_yaml(content, "acts/act1.yaml", lambda d: d["presence"][0].update(join="23시"))
    assert has(content, "schema", "HH:MM")


def test_added_rule_needs_author(content: Path) -> None:
    edit_yaml(content, "rules/rules.yaml", lambda d: d["rules"][1].pop("author"))
    assert has(content, "schema", "author가 필요함")


def test_rule_author_mismatch(content: Path) -> None:
    edit_yaml(content, "characters/npc_a.yaml", lambda d: d.update(rules_written=[]))
    assert has(content, "rule_author_mismatch")


def test_first_version_mismatch(content: Path) -> None:
    edit_yaml(content, "rules/rules.yaml", lambda d: d["rules"][1].update(first_version="v1"))
    assert has(content, "version_first_mismatch", "처음 나오는 버전은 v2")


def test_version_drops_rule(content: Path) -> None:
    def fn(d: dict) -> None:
        d["versions"].append({"id": "v3", "rules": ["r2"], "received": {"act": "act1"}})

    edit_yaml(content, "rules/rules.yaml", fn)
    assert has(content, "version_dropped_rule", "r1")


def test_reaction_event_must_cover_rule(content: Path) -> None:
    edit_yaml(content, "acts/common.yaml", lambda d: d["reaction_events"][0]["when"].update(rules=[]))
    assert codes(content)  # 빈 rules 목록 또는 반응 불일치
    edit_yaml(content, "acts/common.yaml", lambda d: d["reaction_events"][0]["when"].update(rules=["r1"]))
    assert has(content, "reaction_mismatch")


def test_never_say_conflicts_with_knows(content: Path) -> None:
    edit_yaml(content, "characters/npc_a.yaml", lambda d: d["knows"].append("f_hidden"))
    assert has(content, "never_say_conflict", "f_hidden")


def test_script_entity_cannot_know_facts(content: Path) -> None:
    edit_yaml(content, "characters/script_x.yaml", lambda d: d.update(knows=["f_public"]))
    assert has(content, "schema", "knows/secrets/speech")


def test_llm_npc_needs_never_say(content: Path) -> None:
    edit_yaml(content, "characters/npc_a.yaml", lambda d: d.update(never_say=[]))
    assert has(content, "schema", "never_say")


def test_bbs_handle_mismatch(content: Path) -> None:
    p = content / "bbs/act1/bbs_t_morning.md"
    p.write_text(p.read_text(encoding="utf-8").replace("handle: 시험맨", "handle: 딴사람"), encoding="utf-8")
    assert has(content, "bbs_mismatch", "handle")


def test_bbs_needs_title_line(content: Path) -> None:
    p = content / "bbs/act1/bbs_t_morning.md"
    p.write_text(p.read_text(encoding="utf-8").replace("제목 : ", ""), encoding="utf-8")
    assert has(content, "bbs_title")


def test_declared_post_without_file_is_warning(content: Path) -> None:
    (content / "bbs/act1/bbs_t_morning.md").unlink()
    assert codes(content) == []
    assert has(content, "bbs_not_written", "bbs_t_morning", severity="warning")


def test_flag_never_set_is_warning(content: Path) -> None:
    edit_yaml(
        content, "acts/act1.yaml", lambda d: d["act_complete_when"]["all"].append({"flag": "typo_flag"})
    )
    assert has(content, "flag_never_set", "typo_flag", severity="warning")


def test_fallback_needs_default(content: Path) -> None:
    edit_yaml(content, "fallback/act1.yaml", lambda d: d["npc_a"].pop("default"))
    assert has(content, "schema", "default")


def test_fallback_topic_must_exist(content: Path) -> None:
    edit_yaml(content, "fallback/act1.yaml", lambda d: d["npc_a"].update(mod222=["x"]))
    assert has(content, "ref_missing", "mod222")


def test_yaml_syntax_error(content: Path) -> None:
    (content / "acts/act1.yaml").write_text("id: [act1\n", encoding="utf-8")
    assert has(content, "yaml_syntax")


def test_one_default_difficulty(content: Path) -> None:
    edit_yaml(content, "config/difficulty.yaml", lambda d: d["modes"]["normal"].update(default=False))
    assert has(content, "schema", "기본 난이도")


def test_flags_set_by_server_code_are_not_flag_never_set(content: Path) -> None:
    edit_yaml(
        content, "acts/act1.yaml", lambda d: d["act_complete_when"]["all"].append({"flag": "confessed_all"})
    )
    assert not has(content, "flag_never_set", "confessed_all", severity="warning")


def test_code_set_flags_are_really_set_in_code() -> None:
    """CODE_SET_FLAGS 목록이 코드와 어긋나지 않게: 각 이름이 app/ 안에서 flags.add로 세워진다."""
    from app.content.checks import CODE_SET_FLAGS

    app_dir = Path(__file__).resolve().parents[1] / "app"
    src = "\n".join(p.read_text(encoding="utf-8") for p in app_dir.rglob("*.py"))
    for flag in CODE_SET_FLAGS:
        assert f'flags.add("{flag}")' in src, flag
