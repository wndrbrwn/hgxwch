"""개발용 스트리밍 확인: `uv run python -m app.llm "할 말"`.

게임 대사가 아니라 연결 확인용이다. 검증기를 거치지 않으므로 이 출력을 게임에 쓰지 않는다.
"""

import asyncio
import sys

from app.llm import CallStats, ChatMessage, GenerationParams, LLMError, create_provider


async def run(prompt: str) -> int:
    provider = create_provider()
    stats = CallStats(provider=provider.name, model=provider.default_model)
    messages = [
        ChatMessage(role="system", content="한국어로 한두 문장만 답한다."),
        ChatMessage(role="user", content=prompt),
    ]
    try:
        async for chunk in provider.stream(messages, GenerationParams(max_tokens=80), stats):
            print(chunk, end="", flush=True)
    except LLMError as e:
        print(f"\n[{type(e).__name__}] {e}", file=sys.stderr)
        return 1
    finally:
        await provider.aclose()
    print(
        f"\n-- {stats.provider}/{stats.model} 첫 조각 {stats.first_token_ms:.0f}ms, "
        f"전체 {stats.total_ms:.0f}ms, 토큰 {stats.prompt_tokens}+{stats.completion_tokens}",
        file=sys.stderr,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(run(" ".join(sys.argv[1:]) or "오늘 밤 날씨 어때?")))
