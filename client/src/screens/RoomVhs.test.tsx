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

it("잡음 글자 대신 vhs/ 이미지 틀을 쓰고, 거꾸로 틀면 트래킹 화면과 REV 표시로 바뀐다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(
    <GameProvider api={api}>
      <RoomVhs />
    </GameProvider>,
  );
  expect(document.body.textContent).not.toContain("▒");
  const img = () => document.querySelector(".vhs-frame img")!.getAttribute("src");
  expect(img()).toBe("/assets/vhs/crt_blank.png");
  expect(document.querySelector(".vhs-frame .vhs")).not.toBeNull();
  const input = screen.getByLabelText("입력");
  await act(async () => {
    fireEvent.change(input, { target: { value: "2" } });
    fireEvent.submit(input.closest("form")!);
  });
  expect(img()).toBe("/assets/vhs/tracking_error.png");
  expect(document.querySelector(".vhs-osd")!.textContent).toBe("◀ REV");
});
