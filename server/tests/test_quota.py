"""무료 한도: 막·판·출처별 호출 수, 차단기, 전화선 상태. 막혀도 대화와 진행은 이어진다."""

import asyncio
from datetime import UTC, datetime, timedelta

import pytest

from app.ai.dialogue import NpcDialogue
from app.ai.validator import RuleValidator
from app.api.models import NpcMessageEvent
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore
from app.llm import GatewayConfig, LLMBudgetExceeded, LLMDailyLimit, LLMGateway, LLMUnavailable
from app.llm.fake import FakeProvider
from app.llm.quota import Breaker, CallQuota, QuotaLimits

ODD = "어제 산 양말이 짝짝이인데 그냥 신을까요 말까요 고민이에요"  # 써 둔 주제에 없는 말


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def seated(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    s.connect()
    s.move("club")
    s.move("chat_room")
    s.live.room = {"별사탕"}
    return s


def talk(d, s, npc, text=ODD):
    return asyncio.run(d.generate(s, npc, text))


def dialogue(content, provider, limits=None, breaker=None, **kw):
    quota = CallQuota(limits or QuotaLimits(), breaker or Breaker())
    return NpcDialogue(content, LLMGateway([provider], GatewayConfig()), RuleValidator(), quota=quota, **kw)


def test_limits_default_on_for_remote_and_off_for_local() -> None:
    assert QuotaLimits.from_env({}, limited=False) == QuotaLimits(0, 0, 0)
    assert QuotaLimits.from_env({}, limited=True) == QuotaLimits(8, 30, 90)
    assert QuotaLimits.from_env({"AI_CALLS_PER_ACT": "5"}, limited=False).per_act == 5


def test_act_game_and_source_limits() -> None:
    q = CallQuota(QuotaLimits(per_act=2, per_game=3, per_source_day=4))
    calls: dict[int, int] = {}
    q.spend(calls, 1, "a")
    q.spend(calls, 1, "a")
    with pytest.raises(LLMBudgetExceeded):
        q.spend(calls, 1, "a")
    q.spend(calls, 2, "a")
    with pytest.raises(LLMBudgetExceeded):
        q.spend(calls, 3, "a")  # 판 상한
    assert calls == {1: 2, 2: 1}
    q.spend({}, 1, "a")
    with pytest.raises(LLMBudgetExceeded):
        q.spend({}, 1, "a")  # 새 판을 만들어도 같은 출처면 하루 상한에 걸린다
    q.spend({}, 1, "b")


def test_source_count_starts_over_the_next_day() -> None:
    day = ["2026-12-23"]
    q = CallQuota(QuotaLimits(per_source_day=1), today=lambda: day[0])
    q.spend({}, 1, "a")
    assert q.blocked({}, 1, "a")
    day[0] = "2026-12-24"
    assert q.blocked({}, 1, "a") is None


def test_breaker_rests_after_failures_and_until_midnight_when_the_day_is_spent() -> None:
    t, day = [0.0], [datetime(2026, 12, 23, 21, 0, tzinfo=UTC)]
    b = Breaker(failures=3, cooldown_sec=600, now=lambda: t[0], utc_now=lambda: day[0])
    b.fail(LLMUnavailable("x"))
    b.fail(LLMUnavailable("x"))
    b.ok()  # 이어지지 않은 실패는 세지 않는다
    for _ in range(3):
        assert not b.open
        b.fail(LLMUnavailable("x"))
    assert b.open
    t[0] = 601
    assert not b.open
    b.fail(LLMDailyLimit("x"))
    assert b.open
    t[0] = 10_000
    day[0] += timedelta(hours=2, minutes=59)
    assert b.open
    day[0] += timedelta(minutes=1)
    assert not b.open


def test_out_of_calls_uses_written_lines_and_shows_no_carrier(content) -> None:
    provider = FakeProvider(["넹 그거 완전 웃겨용ㅋㅋ"])
    d = dialogue(content, provider, QuotaLimits(per_act=1, per_game=5))
    s, npc = seated(content), content.characters["byeolsatang"]
    assert d.line_view(s).model_dump() == {"units": 0, "units_max": 5, "state": "open"}
    talk(d, s, npc)
    used = len(provider.calls)
    assert used == 1
    assert d.line_view(s).state == "no_carrier"
    line, _ = talk(d, s, npc, "그럼 장갑은 어떻게 할까요 한쪽만 남았는데")
    assert line and len(provider.calls) == used
    assert d.line_view(s).units == 1


def test_retries_count_and_stop_at_the_setting(content) -> None:
    provider = FakeProvider(["저는 인공지능 언어 모델입니다."])
    d = dialogue(content, provider, QuotaLimits(per_act=8), max_retries=1)
    s = seated(content)
    line, attempts = talk(d, s, content.characters["byeolsatang"])
    assert attempts == len(provider.calls) == 2 == s.calls_by_act[1]
    assert "인공지능" not in line


def test_a_broken_provider_is_left_alone_after_three_failures(content) -> None:
    provider = FakeProvider([LLMUnavailable("down")])
    d = dialogue(content, provider)
    s, npc = seated(content), content.characters["byeolsatang"]
    for i in range(6):
        line, _ = talk(d, s, npc, f"{ODD} {i}")
        assert line
    assert len(provider.calls) == 3
    assert d.line_view(s).state == "no_carrier"


def test_thinking_out_loud_never_reaches_the_room(content) -> None:
    d = dialogue(content, FakeProvider(["<think>유저가 양말을 물었다</think>넹 그냥 신어용ㅋㅋ"]))
    line, _ = talk(d, seated(content), content.characters["byeolsatang"])
    assert "유저" not in line and "think" not in line


def test_room_keeps_talking_when_blocked(content) -> None:
    d = dialogue(content, FakeProvider([LLMDailyLimit("spent")]))
    s = seated(content)

    async def go():
        return [e async for e in d.reply(s, "whisper", "별사탕", ODD)]

    assert any(isinstance(e, NpcMessageEvent) and e.chunk for e in asyncio.run(go()))


def test_with_generation_turned_off_nobody_is_called_and_the_line_stays_up(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    p = FakeProvider(["안 나와야 함"])

    async def nosleep(_):
        return None

    d = NpcDialogue(content, LLMGateway([p]), RuleValidator(), sleep=nosleep, quota=CallQuota(off=True))

    async def go():
        return [e async for e in d.reply(s, "whisper", "별사탕", ODD) if isinstance(e, NpcMessageEvent)]

    for _ in range(5):
        assert "".join(e.chunk for e in asyncio.run(go()))
    assert p.calls == [] and s.calls_by_act == {}
    line = d.line_view(s)
    assert (line.units, line.state) == (0, "open")
