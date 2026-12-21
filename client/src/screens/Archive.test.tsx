import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { Archive, toMedia } from "./Archive";

afterEach(cleanup);

it("파일 번호와 명령을 MediaAction으로 바꾼다", () => {
  expect(toMedia("1", "3")).toEqual({ type: "media", action: "reverse_play", target: "london_wav" });
  expect(toMedia("2", "2")).toEqual({ type: "media", action: "zoom", target: "photo" });
  expect(toMedia("2", "3")).toBeNull();
  expect(toMedia("9", "1")).toBeNull();
});

it("파일을 고르면 명령 목록이 나온다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(<GameProvider api={api}><Archive /></GameProvider>);
  await act(async () => {
    const input = screen.getByLabelText("입력");
    fireEvent.change(input, { target: { value: "1" } });
    fireEvent.submit(input.closest("form")!);
  });
  expect(document.body.textContent).toContain("3. 거꾸로");
});
