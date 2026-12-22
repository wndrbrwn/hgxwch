"""LLM 게이트웨이: 모델 라우팅, 캐시, 비용 상한, 대체 Provider, fallback 모드."""

import asyncio

import pytest

from app.llm import (
    ChatMessage,
    GatewayConfig,
    LLMBudgetExceeded,
    LLMGateway,
    LLMSettings,
    LLMUnavailable,
    create_gateway,
)
from app.llm.base import LLMBadResponse
from app.llm.fake import FakeProvider
from app.llm.gateway import cache_key

MSG = [ChatMessage(role="user", content="안녕")]


def run(coro):
    return asyncio.run(coro)


def test_routes_model_by_task():
    p = FakeProvider(["응"])
    g = LLMGateway([p], GatewayConfig(model_by_task={"classify": "small", "npc": None}))
    run(g.run("classify", "s1", MSG))
    run(g.run("npc", "s1", MSG))
    assert p.calls[0][1].model == "small"
    assert p.calls[1][1].model is None  # Provider 기본 모델


def test_cache_hit_skips_provider_and_budget():
    p = FakeProvider(["안녕하세요"])
    g = LLMGateway([p], GatewayConfig(session_call_limit=1))
    k = cache_key("npc", "sysop", ["act1"], "안녕?")
    assert run(g.run("npc", "s1", MSG, key=k)).text == "안녕하세요"
    again = run(
        g.run("npc", "s1", MSG, key=cache_key("npc", "sysop", ["act1"], "안녕!!"))
    )  # 정규화로 같은 질문
    assert again.text == "안녕하세요" and len(p.calls) == 1
    assert g.session_calls("s1") == 1 and g.calls[-1].cached


def test_cache_key_differs_by_npc_state_and_question():
    base = cache_key("npc", "sysop", ["act1"], "안녕")
    assert base != cache_key("npc", "chulgeun", ["act1"], "안녕")
    assert base != cache_key("npc", "sysop", ["act2"], "안녕")
    assert base != cache_key("npc", "sysop", ["act1"], "잘가")
    assert base == cache_key("npc", "sysop", ["act1"], "  안녕 ")


def test_invalidate_drops_cached_reply():
    p = FakeProvider(["첫째", "둘째"])
    g = LLMGateway([p])
    k = "k"
    assert run(g.run("npc", "s", MSG, key=k)).text == "첫째"
    g.invalidate(k)
    assert run(g.run("npc", "s", MSG, key=k)).text == "둘째"


def test_cache_expires():
    t = [0.0]
    p = FakeProvider(["a", "b"])
    g = LLMGateway([p], GatewayConfig(cache_ttl_sec=10), now=lambda: t[0])
    run(g.run("npc", "s", MSG, key="k"))
    t[0] = 11
    assert run(g.run("npc", "s", MSG, key="k")).text == "b"


def test_session_call_limit_is_per_session():
    g = LLMGateway([FakeProvider(["x"])], GatewayConfig(session_call_limit=2))
    run(g.run("npc", "a", MSG))
    run(g.run("npc", "a", MSG))
    with pytest.raises(LLMBudgetExceeded):
        run(g.run("npc", "a", MSG))
    run(g.run("npc", "b", MSG))  # 다른 세션은 영향 없다


def test_daily_cost_limit_switches_to_fallback_mode():
    cfg = GatewayConfig(daily_cost_limit_usd=0.001, price_in_per_1k=1.0, price_out_per_1k=1.0)
    g = LLMGateway([FakeProvider(["응"])], cfg)
    assert not g.fallback_mode
    run(g.run("npc", "s", MSG))  # 비용이 상한을 넘는다
    assert g.fallback_mode and g.spent_usd > 0.001
    with pytest.raises(LLMBudgetExceeded):
        run(g.run("npc", "other", MSG))
    assert g.session_cost("s") > 0


def test_daily_cost_resets_when_the_utc_day_changes():
    day = ["1999-12-24"]
    cfg = GatewayConfig(daily_cost_limit_usd=0.001, price_in_per_1k=1.0, price_out_per_1k=1.0)
    g = LLMGateway([FakeProvider(["응", "응"])], cfg, today=lambda: day[0])
    run(g.run("npc", "s", MSG))
    assert g.fallback_mode
    day[0] = "1999-12-25"
    assert not g.fallback_mode and g.spent_usd == 0
    run(g.run("npc", "s", MSG))


def test_spent_today_carries_over_a_restart():
    cfg = GatewayConfig(daily_cost_limit_usd=0.5, price_in_per_1k=1.0)
    g = LLMGateway([FakeProvider(["응"])], cfg, spent_today=0.5)
    assert g.fallback_mode


def test_sink_gets_every_record_and_its_errors_do_not_break_calls():
    got = []
    g = LLMGateway([FakeProvider(["응"])], sink=got.append)
    run(g.run("npc", "s", MSG, key="k"))
    run(g.run("npc", "s", MSG, key="k"))  # 캐시
    assert [r.cached for r in got] == [False, True]

    def broken(_):  # type: ignore[no-untyped-def]
        raise OSError("disk full")

    g2 = LLMGateway([FakeProvider(["응"])], sink=broken)
    assert run(g2.run("npc", "s", MSG)).text == "응"


def test_free_provider_never_hits_limit_even_with_zero_limit():
    g = LLMGateway([FakeProvider(["응"])], GatewayConfig(daily_cost_limit_usd=0))
    for _ in range(5):
        run(g.run("npc", "s", MSG))
    assert not g.fallback_mode and g.spent_usd == 0


def test_falls_over_to_next_provider_on_retryable_error():
    main = FakeProvider([LLMUnavailable("down")], name="main")
    backup = FakeProvider(["대체"], name="backup")
    g = LLMGateway([main, backup])
    assert run(g.run("npc", "s", MSG)).text == "대체"
    assert [c.error for c in g.calls] == ["LLMUnavailable", None]


def test_non_retryable_error_does_not_fail_over():
    main = FakeProvider([LLMBadResponse("400")], name="main")
    backup = FakeProvider(["대체"], name="backup")
    g = LLMGateway([main, backup])
    with pytest.raises(LLMBadResponse):
        run(g.run("npc", "s", MSG))
    assert backup.calls == []


def test_all_providers_down_raises_last_error():
    g = LLMGateway([FakeProvider([LLMUnavailable("a")]), FakeProvider([LLMUnavailable("b")])])
    with pytest.raises(LLMUnavailable):
        run(g.run("npc", "s", MSG))


def test_settings_from_env_and_create_gateway():
    s = LLMSettings.from_env(
        {
            "LLM_PROVIDER": "fake",
            "LLM_MODEL_SMALL": "tiny",
            "LLM_SESSION_CALL_LIMIT": "5",
            "LLM_DAILY_COST_LIMIT_USD": "1.5",
            "LLM_FALLBACK_PROVIDER": "fake",
        }
    )
    g = create_gateway(s)
    assert g.config.session_call_limit == 5 and g.config.daily_cost_limit_usd == 1.5
    assert g.config.model_by_task["classify"] == "tiny" and len(g._providers) == 2


def test_session_call_counts_do_not_pile_up(monkeypatch):
    from app.llm import gateway

    monkeypatch.setattr(gateway, "SESSION_CALLS_KEEP", 3)
    g = LLMGateway([FakeProvider(["응"] * 10)])
    for sid in ("a", "b", "c", "d", "a"):
        run(g.run("npc", sid, MSG))
    assert len(g._session_calls) == 3
    assert g.session_calls("a") == 1  # 'a'는 밀려났다가 다시 셌다
    assert g.session_calls("b") == 0 and g.session_calls("d") == 1
