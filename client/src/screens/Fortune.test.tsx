import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import type { CreateSessionRequest } from "../api/types";
import { extraFor, fortuneNo, FORTUNE_KEY, loadPicks, savePicks } from "../game/fortune";
import { GameProvider } from "../game/GameProvider";
import { cells } from "../text/cells";
import * as T from "../text/fortune";
import { MainMenu } from "./MainMenu";

afterEach(() => {
  cleanup();
  localStorage.clear();
});
const text = () => document.body.textContent ?? "";
const pick = async (v: string) => {
  await act(async () => void fireEvent.change(screen.getByLabelText("입력"), { target: { value: v } }));
  await act(async () => void fireEvent.submit(screen.getByLabelText("입력").closest("form")!));
};
async function open(night: string) {
  cleanup();
  class Api extends MockApiClient {
    override async createSession(req: CreateSessionRequest) {
      const r = await super.createSession(req);
      return { ...r, state: { ...r.state, night, handle: "철수" } };
    }
  }
  await act(async () => void render(<GameProvider api={new Api({ delayMs: 0, random: () => 0 })}><MainMenu /></GameProvider>));
  await pick("4");
}
const reading = () => screen.getByTestId("fortune").textContent;

it("어제 쥐띠의 운세가 오늘 소띠의 운세다", () => {
  expect(fortuneNo(1, 2)).toBe(fortuneNo(0, 1));
  expect(fortuneNo(0, 4)).toBe(9);
  expect(new Set(T.SIGNS.map((_, i) => fortuneNo(i, 3))).size).toBe(12);
  expect(T.FORTUNES).toHaveLength(T.SIGNS.length);
});

it("한 줄 더는 어제와 달라진 띠가 먼저, 다음이 두다 만 오목", () => {
  expect(extraFor({ 1: 3 }, 4, 2, true)).toEqual({ kind: "other", sign: 3 });
  expect(extraFor({ 1: 4 }, 4, 2, true)).toEqual({ kind: "unfinished" });
  expect(extraFor({ 1: 4 }, 4, 2, false)).toBeNull();
  expect(extraFor({}, 4, 1, true)).toBeNull();
});

it("망가진 저장과 다른 세션의 것은 버린다", () => {
  savePicks("a", { 1: 11 });
  expect([loadPicks("a"), loadPicks("b")]).toEqual([{ 1: 11 }, {}]);
  localStorage.setItem(FORTUNE_KEY, JSON.stringify({ id: "a", picks: { 1: 12, 2: "3", 9: 1, 3: 0 } }));
  expect(loadPicks("a")).toEqual({ 3: 0 });
});

it("밤이 바뀌면 어제 띠를 기억하고, 마지막 밤에는 첫 밤의 운세가 나온다", async () => {
  await open("n1");
  await pick("13");
  expect(text()).toContain("없는 번호입니다.");
  await pick("4");
  expect(reading()).toContain(T.FORTUNES[3]);
  // 다른 띠를 더 보아도 처음 고른 것만 남는다
  await pick("12");
  expect(reading()).toContain(T.FORTUNES[11]);
  await open("n2");
  await pick("7");
  expect(reading()).toContain("어제는 토끼띠로 보셨습니다.");
  await open("n5");
  await pick("1");
  expect(reading()).toContain(T.FORTUNES[3]);
  await pick("2");
  expect(reading()).toContain(T.NEXT_YEAR);
  await pick("0");
  expect(text()).toContain("누리넷 메인 메뉴");
});

it("줄이 화면 폭을 넘지 않는다", () => {
  for (const l of T.FORTUNES) expect(cells(l)).toBeLessThanOrEqual(76);
});
