import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { parseVhsInput, RoomVhs, VHS_TARGET } from "./RoomVhs";

afterEach(cleanup);

it("입력 번호를 MediaAction으로 바꾼다", () => {
  expect(parseVhsInput("2")).toEqual({ type: "media", action: "reverse_play", target: VHS_TARGET });
  expect(parseVhsInput("9")).toBeNull();
});

it("화면에 안내가 나온다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(
    <GameProvider api={api}>
      <RoomVhs />
    </GameProvider>,
  );
  await act(async () => {
    fireEvent.submit(screen.getByLabelText("입력").closest("form")!);
  });
  expect(document.body.textContent).toContain("1 재생");
});
