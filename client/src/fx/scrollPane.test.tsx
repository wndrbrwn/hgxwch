import { act, cleanup, render } from "@testing-library/react";
import { ScrollPane } from "./Monitor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("맨 아래를 보던 칸은 크게 줄어들어도 마지막 줄을 놓치지 않고, 올려 읽던 칸은 그대로다", () => {
  let resized = () => {};
  vi.stubGlobal("ResizeObserver", class {
    constructor(cb: () => void) {
      resized = cb;
    }
    observe() {}
    disconnect() {}
  });
  const { container } = render(<ScrollPane>글</ScrollPane>);
  const el = container.firstElementChild as HTMLElement;
  const size = { client: 200, all: 1000 };
  Object.defineProperty(el, "clientHeight", { get: () => size.client });
  Object.defineProperty(el, "scrollHeight", { get: () => size.all });
  const scrollTo = (y: number) => act(() => {
    el.scrollTop = y;
    el.dispatchEvent(new Event("scroll"));
  });
  scrollTo(800);
  size.client = 60;
  act(() => resized());
  expect(el.scrollTop).toBe(1000); // 브라우저는 끝(940)에서 멈춘다
  scrollTo(300);
  size.client = 20;
  act(() => resized());
  expect(el.scrollTop).toBe(300);
});
