// 일어서 있는 동안 화면이 바뀔 때. 그림판은 흉내만 내고 자리 상태만 본다.
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BEFORE_SESSION } from "./info";
import { Room } from "./Room";

vi.mock("./engine", async (actual) => {
  const real = await actual<typeof import("./engine")>();
  const nothing = () => undefined;
  return {
    ...real,
    Atlas: class { repaint() {} },
    createEngine: () => ({ mesh: () => ({}), update: nothing, free: nothing, resize: nothing, draw: nothing, dispose: nothing, light: false }),
  };
});
vi.mock("./bake", async (actual) => ({ ...(await actual<typeof import("./bake")>()), bake: () => undefined, bakeAll: async () => undefined }));
vi.mock("./textures", async (actual) => ({
  ...(await actual<typeof import("./textures")>()),
  paintRoom: () => new Proxy({}, { get: () => ({ layer: 0, u: 0, v: 0, w: 1, h: 1 }) }),
}));

beforeEach(() => void vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("일어서 있는데 다른 곳(PC방, 2007년)으로 넘어가면 바로 자리로 돌아와 입력이 잠기지 않는다", async () => {
  const info = { ...BEFORE_SESSION, connected: true, canStand: true };
  const at = (o: object) => <Room info={{ ...info, ...o }}><p>통신</p></Room>;
  const { rerender } = render(at({}));
  await waitFor(() => expect(document.querySelector(".room-on")).not.toBeNull());
  fireEvent.keyDown(window, { key: "F2" });
  expect(document.querySelector("[data-away]")).not.toBeNull();
  rerender(at({ canStand: false, elsewhere: true }));
  expect(document.querySelector("[data-away]")).toBeNull();
  expect(document.querySelector(".room-desk")!.hasAttribute("inert")).toBe(false);
  // 자판도 다시 통신 화면으로 간다
  expect(fireEvent.keyDown(window, { key: "a" })).toBe(true);
});
