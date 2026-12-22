import { act, cleanup, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { Line } from "./ChatRoom";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const line = { kind: "npc", id: "retype-1", handle: "0000", text: "343명.", done: true } as const;
const view = () =>
  render(
    <GameProvider api={new MockApiClient({ delayMs: 0, random: () => 0 })} timing={{ modemMs: 0, typeCps: 10, fx: 0 }}>
      <Line line={line as never} />
    </GameProvider>,
  );

it("다른 화면에 갔다 돌아와도 이미 찍힌 대사를 처음부터 다시 치지 않는다", async () => {
  vi.useFakeTimers();
  const first = view();
  for (let i = 0; i < 12; i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
  }
  expect(screen.getByText(/\[0000\]/).parentElement?.textContent).toBe("[0000] 343명.");
  first.unmount();
  view();
  expect(screen.getByText(/\[0000\]/).parentElement?.textContent).toBe("[0000] 343명.");
});
