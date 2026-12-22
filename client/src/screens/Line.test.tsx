import { cleanup, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { Line } from "./ChatRoom";

afterEach(cleanup);

it("날짜가 찍힌 NPC 줄은 [날짜 시각] [대화명] 글 모양", () => {
  render(
    <GameProvider api={new MockApiClient({ delayMs: 0 })} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Line line={{ kind: "npc", id: "m", handle: "새벽세시", text: "...", done: true, stamp: "97/12/21 01:15" }} />
      <Line line={{ kind: "npc", id: "n", handle: "별사탕", text: "안뇽", done: true, stamp: null }} />
    </GameProvider>,
  );
  expect(screen.getByText("[새벽세시]").parentElement?.textContent).toBe("[97/12/21 01:15] [새벽세시] ...");
  const nick = screen.getByText("[별사탕]");
  expect(nick.parentElement?.textContent).toBe("[별사탕] 안뇽");
  expect(nick.className).toBe("nick-1");
});
