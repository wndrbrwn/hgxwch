import { act, cleanup, render, screen } from "@testing-library/react";
import { MEMO_SIDE_MIN, MemoPaper, memoPlace, PEN_MS, sideRoom, wobble } from "./MemoPaper";
import { memoSheet } from "../text/memo";

const size = (w: number, h: number) => {
  window.innerWidth = w;
  window.innerHeight = h;
};
beforeEach(() => size(1366, 768));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  size(1024, 768);
});
const A = { id: "a", text: "대화방 들어가기", done: false };
const B = { id: "b", text: "편지 읽기", done: false };
/** 지금 보이는 글자만 */
const seen = () => [...document.querySelectorAll<HTMLElement>(".memo-ch")].filter((e) => e.style.visibility !== "hidden").map((e) => e.textContent).join("");

it("종이는 창 안에 다 들어오고, 옆이 좁은 창에는 붙이지 않는다", () => {
  for (const [w, h] of [[1366, 768], [1280, 720], [1920, 1080], [844, 390]] as const) {
    const p = memoPlace(w, h)!;
    expect(p.left + p.width).toBeLessThanOrEqual(w);
    expect(p.width).toBeGreaterThanOrEqual(MEMO_SIDE_MIN);
  }
  expect(memoPlace(390, 844)).toBeNull();
  expect(memoPlace(1024, 768)).toBeNull();
  expect(sideRoom(390, 844)).toBe(0);
});

it("처음 볼 때 있던 줄은 다 적혀 있고, 새 줄은 한 글자씩 적히며, 한 일에는 줄이 그어진다", () => {
  vi.useFakeTimers();
  const { rerender } = render(<MemoPaper lines={[A]} />);
  expect(seen()).toBe("대화방들어가기");
  rerender(<MemoPaper lines={[{ ...A, done: true }, B]} />);
  expect(seen()).toBe("대화방들어가기");
  expect(document.querySelectorAll("li.done")).toHaveLength(1);
  act(() => void vi.advanceTimersByTime(PEN_MS * 2));
  expect(seen()).toBe("대화방들어가기편지");
  act(() => void vi.advanceTimersByTime(PEN_MS * 10));
  expect(seen()).toBe("대화방들어가기편지읽기");
  expect(screen.getAllByRole("listitem").map((l) => l.getAttribute("aria-label"))).toEqual(["대화방 들어가기 (줄 그음)", "편지 읽기"]);
});

it("효과를 끄면 새 줄도 바로 적혀 있고, 줄이 없으면 종이도 없다", () => {
  const { rerender, container } = render(<MemoPaper lines={[]} instant />);
  expect(container.innerHTML).toBe("");
  rerender(<MemoPaper lines={[B]} instant />);
  expect(seen()).toBe("편지읽기");
});

it("글자 흔들림은 같은 줄이면 늘 같고, 화면에 펴는 할 일은 한 것과 안 한 것이 갈린다", () => {
  expect(wobble("a", 3)).toBe(wobble("a", 3));
  expect(wobble("a", 3)).not.toBe(wobble("b", 3));
  expect(memoSheet([{ ...A, done: true }, B]).split("\n").slice(1)).toEqual(["■ 대화방 들어가기", "□ 편지 읽기"]);
});
