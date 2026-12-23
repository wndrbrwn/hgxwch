import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import type { CreateSessionRequest } from "../api/types";
import { GameProvider } from "../game/GameProvider";
import { loadEnds, noteUse, USAGE_KEY, usageRows } from "../game/usage";
import * as T from "../text/usage";
import { MainMenu } from "./MainMenu";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("첫 밤에는 지금 접속한 것만 있다", () => {
  expect(usageRows(1, "1999-12-28T00:30:00", {})).toEqual([{ from: "1999-12-27T23:00", to: null, minutes: 90 }]);
});
it("접속을 끊은 때부터 다음 접속까지도 이용 시간이 되고, 내일 것이 먼저 적힌다", () => {
  const rows = usageRows(4, "1999-12-30T23:10:00", { 1: "1999-12-28T02:40", 2: "1999-12-29T03:00" });
  expect(rows.map((r) => [r.from.slice(8), r.to?.slice(8) ?? null, r.minutes])).toEqual([
    ["27T23:00", "28T02:40", 220],
    ["28T14:22", "28T14:23", 1],
    ["28T23:00", "29T03:00", 240],
    ["29T03:01", "29T22:59", 1198],
    ["29T23:00", "30T04:00", 300],
    ["30T04:01", "30T22:59", 1138],
    ["30T23:00", null, 10],
    ["31T23:00", null, null],
  ]);
});
it("그 밤 안의 시각만 이 세션에 남긴다", () => {
  noteUse("a", 1, "1999-12-28T02:40:31");
  noteUse("a", 2, "1999-12-28T23:05:00");
  expect(loadEnds("a")).toEqual({ 1: "1999-12-28T02:40", 2: "1999-12-28T23:05" });
  expect(loadEnds("b")).toEqual({});
  localStorage.setItem(USAGE_KEY, JSON.stringify({ id: "a", ends: { 1: "1999-12-30T02:40", 2: 3, 9: "1999-12-28T02:40" } }));
  expect(loadEnds("a")).toEqual({});
});
it("메인 메뉴 5번. 접속해 있던 시각이 저절로 적힌다", async () => {
  class Api extends MockApiClient {
    override async createSession(req: CreateSessionRequest) {
      const r = await super.createSession(req);
      return { ...r, state: { ...r.state, night: "n2", connected: true, handle: "철수", game_clock: "1999-12-29T00:15:00" } };
    }
  }
  await act(async () => void render(<GameProvider api={new Api({ delayMs: 0, random: () => 0 })}><MainMenu /></GameProvider>));
  expect(loadEnds("mock-session")).toEqual({ 2: "1999-12-29T00:15" });
  const pick = async (v: string) => {
    await act(async () => void fireEvent.change(screen.getByLabelText("입력"), { target: { value: v } }));
    await act(async () => void fireEvent.submit(screen.getByLabelText("입력").closest("form")!));
  };
  await pick("5");
  expect(screen.getByTestId("usage").textContent).toContain("12/28   14:22   14:23     1분");
  expect(document.body.textContent).toContain(T.total(300 + 1 + 75));
  await pick("0");
  expect(document.body.textContent).toContain("누리넷 메인 메뉴");
});
