import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { A_LINE, C_LINES, CLOSED } from "../text/ending";
import { hasLastLogin, LastLogin, TIMES, typedAt } from "./LastLogin";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const text = () => document.body.textContent ?? "";
const show = (ending: string, words: string | null = null, onDone = () => {}) =>
  render(<LastLogin ending={ending} handle="철수" words={words} fx={1} onDone={onDone} />);
const go = (sec: number) => act(() => void vi.advanceTimersByTime(sec * 1000));

it("대사는 act4 엔딩 문안 그대로다", () => {
  const yaml = readFileSync(join(__dirname, "../../../content/acts/act4.yaml"), "utf8");
  expect(yaml).toContain(`'${A_LINE}'`);
  expect(yaml).toContain(`'${C_LINES.join(" ")}'`);
  expect(hasLastLogin("bad")).toBe(false);
});

it("A: 일곱 명이 2000년 1월 1일부터 접속해 있고, 내 대화명이 말을 건다", () => {
  vi.useFakeTimers();
  show("A");
  expect(text()).toContain("(7명)");
  expect(text()).not.toContain(A_LINE);
  go(17);
  expect(text().match(/접속 2000-01-01 00:00/g)).toHaveLength(7);
  expect(text()).toContain("철수님이 입력 중…");
  go(4);
  expect(text()).toContain(`[철수] ${A_LINE}`);
});

it("B: 빈 방에서 물고기자리가 입력 중이고, 내 입력창에 내 글이 쳐지다 02:22에 끊긴다", () => {
  vi.useFakeTimers();
  show("B", "미안하다고 했어야 했는데 못 했다");
  expect(text()).not.toContain("물고기자리");
  go(7);
  expect(text()).toContain("물고기자리님이 입력 중…");
  go(8);
  expect(screen.getByLabelText("입력창").textContent).toBe(`> ${"미안하다고 했어야".slice(0, typedAt(15, 11))}█`);
  expect(text()).toContain("02:21");
  go(TIMES.B!.end);
  expect(text()).toContain("02:22");
  expect(text()).toContain(CLOSED);
});

it("끝나기 전에는 넘어가지 않고, 끝난 뒤 키를 누르면 크레딧으로 간다", () => {
  vi.useFakeTimers();
  const done = vi.fn();
  show("D", null, done);
  go(10);
  expect(text()).toContain("마지막 접속일 : 오늘");
  fireEvent.keyDown(window, { key: "a" });
  expect(done).not.toHaveBeenCalled();
  go(TIMES.D!.end + 1);
  go(4);
  fireEvent.keyDown(window, { key: "a" });
  expect(done).toHaveBeenCalledTimes(1);
});
