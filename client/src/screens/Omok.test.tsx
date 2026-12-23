import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { parseCell } from "../game/omok";
import { loadBook } from "../game/omokGame";
import * as T from "../text/omok";
import { MainMenu } from "./MainMenu";
import { Omok } from "./Omok";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const text = () => document.body.textContent ?? "";
const type = async (v: string) => {
  const input = screen.getByLabelText("입력");
  await act(async () => {
    fireEvent.change(input, { target: { value: v } });
    fireEvent.submit(input.closest("form")!);
  });
};
const open = async (ui = <Omok onClose={() => undefined} thinkMs={[0, 0]} />) => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await act(async () => void render(<GameProvider api={api}>{ui}</GameProvider>));
};
const saved = () => JSON.parse(localStorage.getItem("hgxwch.omok")!) as { id: string };

it("메인 메뉴 2번으로 열고 0번으로 돌아온다", async () => {
  await open(<MainMenu />);
  await type("2");
  expect(text()).toContain(T.RULE_LINES[0]);
  await type("8");
  expect(text()).toContain("없는 번호입니다.");
  await type("0");
  expect(text()).toContain("누리넷 메인 메뉴");
});

it("자리 이름으로 두면 상대가 받는다. 한글 자판으로 쳐도 된다", async () => {
  await open();
  await type("2");
  await type("ㅗ8");
  expect(text()).toContain("흑 H8");
  await waitFor(() => expect(text()).toContain("  2  백"));
  expect(text()).toContain(T.YOUR_TURN);
  await type("H8");
  expect(text()).toContain(T.TAKEN);
  await type("z9");
  expect(text()).toContain(T.BAD_CELL);
  expect(loadBook(saved().id).game?.moves).toHaveLength(2);
});

it("새 판은 한 번 묻고, 두던 판은 진 것으로 적는다", async () => {
  await open();
  await type("1");
  await type("h8");
  await type("1");
  expect(text()).toContain(T.ASK_RESIGN);
  await type("0");
  expect(text()).toContain("흑 H8");
  await type("1");
  await type("1");
  expect(text()).toContain("0승 1패");
});

it("마우스는 바로 두고, 손가락은 같은 자리를 두 번 눌러야 둔다", async () => {
  await open();
  await type("1");
  const board = screen.getByLabelText(T.BOARD);
  board.getBoundingClientRect = () => ({ left: 0, top: 0, width: 160, height: 160 }) as DOMRect;
  // 반으로 줄인 화면의 I9 = 칸 (8, 8)
  const tap = (pointerType: string, col: number) =>
    act(async () => {
      const down = new MouseEvent("pointerdown", { bubbles: true });
      Object.defineProperty(down, "pointerType", { value: pointerType });
      board.dispatchEvent(down);
      fireEvent.click(board, { clientX: 10 + col * 10 + 5, clientY: 95 });
    });
  await tap("touch", 8);
  expect(text()).toContain(T.tapAgain("I9"));
  expect(text()).not.toContain("흑 I9");
  await tap("touch", 8);
  expect(text()).toContain("흑 I9");
  await waitFor(() => expect(text()).toContain(T.YOUR_TURN));
  const taken = loadBook(saved().id).game!.moves.map((m) => m.c);
  const col = [0, 1, 2].find((x) => !taken.includes(parseCell("A9")! + x))!;
  await tap("mouse", col);
  expect(loadBook(saved().id).game!.moves.length).toBeGreaterThan(2);
});
