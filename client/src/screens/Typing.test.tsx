import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import type { CreateSessionRequest } from "../api/types";
import { GameProvider } from "../game/GameProvider";
import { cells } from "../text/cells";
import * as T from "../text/typing";
import { MainMenu } from "./MainMenu";
import { Typing } from "./Typing";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const text = () => document.body.textContent ?? "";
let clock = 0;
const input = () => screen.getByLabelText("입력");
const send = () => act(async () => void fireEvent.submit(input().closest("form")!));
const put = (v: string) => act(async () => void fireEvent.change(input(), { target: { value: v } }));
/** 한 글자씩 친다 */
const typeOut = async (v: string, msPerChar = 100) => {
  const all = Array.from(v);
  for (let i = 1; i <= all.length; i++) {
    clock += msPerChar;
    await put(all.slice(0, i).join(""));
  }
  await send();
};
const pick = async (v: string) => {
  await put(v);
  await send();
};
const target = () => screen.getByTestId("typing-target").textContent!;

async function open(night = "n1", ui = <Typing onClose={() => undefined} now={() => clock} />) {
  clock = 1000;
  class Api extends MockApiClient {
    override async createSession(req: CreateSessionRequest) {
      const r = await super.createSession(req);
      return { ...r, state: { ...r.state, night, handle: "철수" } };
    }
  }
  const api = new Api({ delayMs: 0, random: () => 0 });
  await act(async () => void render(<GameProvider api={api}>{ui}</GameProvider>));
}

it("메인 메뉴 3번으로 열고 0번으로 돌아온다", async () => {
  await open("n1", <MainMenu />);
  await pick("3");
  expect(text()).toContain(T.RANKS);
  await pick("7");
  expect(text()).toContain("없는 번호입니다.");
  await pick("0");
  expect(text()).toContain("누리넷 메인 메뉴");
});

it("다섯 줄을 치면 타수를 재고 순위에 올린다", async () => {
  await open();
  await pick("1");
  for (let i = 0; i < 5; i++) await typeOut(target());
  expect(text()).toContain("정확도 100.0%");
  expect(text()).toContain(T.NEW_BEST);
  expect(text()).toMatch(/철수 +\d+타/);
});

it("붙여 넣은 글은 순위에 올리지 않는다", async () => {
  await open();
  await pick("1");
  for (let i = 0; i < 5; i++) await pick(target());
  expect(text()).toContain(T.TOO_FAST);
  expect(text()).not.toMatch(/철수 +\d+타/);
});

it("아무렇게나 빨리 친 것은 순위에 올리지 않는다", async () => {
  await open();
  await pick("1");
  for (let i = 0; i < 5; i++) await typeOut("ㅁㄴㅇㄹ", 10);
  expect(text()).toContain(T.TOO_MANY_TYPOS);
});

it("적힌 대로 치지 않으면 맞춤법이 맞아도 오타다", async () => {
  await open("n3");
  await pick("1");
  await typeOut(target());
  expect(target()).toContain("몇일");
  await typeOut(target().replace("몇일", "며칠"));
  expect(text()).toContain("오타 2");
  expect([...document.querySelectorAll(".typo")].map((e) => e.textContent)).toEqual(["며", "칠"]);
});

it("넷째 밤의 글은 지운 횟수와 대화명을 안다. 기록을 끄면 세지 않는다", async () => {
  await open("n4");
  await pick("1");
  await put("가나");
  await put("가");
  await put("");
  await pick("0");
  await pick("1");
  expect(target()).toBe("지금까지 2번 지우셨습니다.");
  cleanup();
  localStorage.setItem("hgxwch.settings", JSON.stringify({ sound: 3, fx: 3, record: false }));
  await open("n4");
  await pick("1");
  expect(target()).toBe("지운 글자는 적지 말라고 하셨습니다.");
});

it("순위표의 칸이 맞고, 줄이 화면 폭을 넘지 않는다", () => {
  for (const n of ["n1", "n2", "n3", "n4", "n5"]) {
    const rows = T.memberRanks(n).map((r, i) => T.rankRow(i + 1, r));
    const col = rows.map((r) => cells(r.slice(0, r.indexOf("%"))));
    expect(Math.max(...col) - Math.min(...col)).toBeLessThanOrEqual(1);
    for (const r of rows) expect(cells(r)).toBeLessThanOrEqual(78);
    for (const l of T.SHEETS[n]!.lines) expect(cells(typeof l === "string" ? l : l({ handle: "가나다라마바사아", erased: 9999 }))).toBeLessThanOrEqual(76);
  }
});
