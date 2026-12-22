"""NPC 장기 기억과 신뢰도: 코드 규칙, 밤 상한, 밤이 바뀌어도 유지, 프롬프트 반영."""

import pytest

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore
from app.game.memory import NIGHT_GAIN_CAP, NIGHT_LOSS_CAP, NpcMemory, classify


@pytest.mark.parametrize(
    ("text", "clues", "want"),
    [
        ("가만 안 둔다", False, "threat"),
        ("괜찮아요? 걱정돼서", False, "empathy"),
        ("이 로그 봐요, 증거예요", True, "evidence"),
        ("이 로그 봐요, 증거예요", False, "neutral"),  # 단서 없이 증거를 대는 척은 안 통한다
        ("신고할 거야 증거도 있어", True, "threat"),  # 위협이 우선
        ("오늘 뭐해", False, "neutral"),
    ],
)
def test_classify(text, clues, want):
    assert classify(text, has_clues=clues) == want


def test_trust_clamped_and_night_caps():
    m = NpcMemory()
    t = 50
    for _ in range(20):
        t = m.apply(t, "empathy")
    assert t == 50 + NIGHT_GAIN_CAP  # 도배해도 한 밤에 이만큼만
    m2, t2 = NpcMemory(), 50
    for _ in range(20):
        t2 = m2.apply(t2, "threat")
    assert t2 == 50 + NIGHT_LOSS_CAP
    m3 = NpcMemory()
    assert m3.apply(2, "threat") == 0  # 0 아래로 안 내려감
    assert NpcMemory().apply(99, "empathy") == 100


def test_close_night_summary_has_no_raw_text_and_resets():
    m = NpcMemory()
    t = m.apply(40, "threat")
    m.close_night("n1", t)
    assert len(m.summaries) == 1 and "윽박지른" in m.summaries[0] and "경계" in m.summaries[0]
    assert (m.spoken, m.night_delta, m.intents) == (0, 0, {})
    m.close_night("n2", t)  # 말을 안 걸었던 밤은 요약을 남기지 않는다
    assert len(m.summaries) == 1


def test_summaries_keep_only_latest():
    m = NpcMemory()
    for i in range(10):
        m.apply(40, "empathy")
        m.close_night(f"n{i}", 43)
    assert len(m.summaries) == 4 and m.summaries[-1].startswith("n9")


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def _room(content):
    s = SessionStore(content).create()
    s.signup("김철수", "손님★")
    s.connect()
    s.move("club")
    s.move("chat_room")
    return s


def test_dialogue_updates_trust_and_memory_survives_night(content):
    s = _room(content)
    npc = content.characters["britpop"]
    base = s.trust_of(npc.id, npc.trust_initial)
    s.npc_trust.pop(npc.id, None)
    mem = s.memory_of(npc.id)
    s.npc_trust[npc.id] = mem.apply(base, classify("괜찮아요?", has_clues=False))
    assert s.npc_trust[npc.id] == base + 3
    s.advance_night()
    assert s.memory_of(npc.id).summaries and s.npc_trust[npc.id] == base + 3
    assert s.memory_of(npc.id).night_delta == 0  # 새 밤은 상한이 다시 열린다


def test_memory_reaches_prompt(content):
    from app.ai.prompt import system_prompt

    npc = content.characters["britpop"]
    from app.ai.facts import PublicFacts

    pf = PublicFacts([], [], [], frozenset())
    text = system_prompt(npc, pf, memory=["n1 밤: 그 사람이 말을 2번 걸었다."])
    assert "[기억]" in text and "n1 밤" in text
    assert "[기억]" not in system_prompt(npc, pf)


@pytest.mark.parametrize("text", ["귀신 믿어요?", "죽인다 이 노래", "로그인이 안 돼요"])
def test_everyday_words_do_not_move_trust(text):
    assert classify(text, has_clues=True) == "neutral"
