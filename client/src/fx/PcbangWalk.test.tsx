import { act, cleanup, render, screen } from "@testing-library/react";
import { PcbangWalk, project, walkCamera, WALK_SEC } from "./PcbangWalk";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("카메라는 걷고, 빈자리 앞에서 오른쪽으로 돌고, 멈춘다", () => {
  expect(walkCamera(0)).toEqual({ z: 0, pan: 0, bob: 0 });
  const mid = walkCamera(0.35);
  expect(mid.z).toBeGreaterThan(0);
  expect(mid.pan).toBe(0);
  expect(Math.abs(mid.bob)).toBeLessThanOrEqual(2);
  expect(walkCamera(0.7).pan).toBe(0);
  expect(walkCamera(0.85).pan).toBe(1);
  const end = walkCamera(1);
  expect(end).toEqual({ ...walkCamera(0.9), bob: 0 });
});

it("카메라 뒤는 그리지 않고, 고개를 돌리면 장면이 왼쪽으로 밀린다", () => {
  const cam = { z: 5, pan: 0, bob: 0 };
  expect(project(0, 0, 5, cam)).toBeNull();
  const front = project(1, 0, 7, cam)!;
  const turned = project(1, 0, 7, { ...cam, pan: 1 })!;
  expect(turned[0]).toBeLessThan(front[0]);
});

it("30초가 지나면 끝나고, 효과를 끄면 바로 끝난다", () => {
  vi.useFakeTimers();
  const done = vi.fn();
  render(<PcbangWalk fx={1} onDone={done} />);
  expect(screen.getByRole("img", { name: "PC방 통로" })).toBeTruthy();
  act(() => void vi.advanceTimersByTime((WALK_SEC - 1) * 1000));
  expect(done).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(1000));
  expect(done).toHaveBeenCalled();
  const off = vi.fn();
  render(<PcbangWalk fx={0} onDone={off} />);
  expect(off).toHaveBeenCalled();
});

it("입력칸에 글이 있으면 스페이스는 띄어쓰기로 두고 건너뛰지 않는다", () => {
  const done = vi.fn();
  render(
    <>
      <input aria-label="입력" defaultValue="다들" />
      <PcbangWalk fx={1} onDone={done} />
    </>,
  );
  const input = screen.getByLabelText("입력");
  input.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
  expect(done).not.toHaveBeenCalled();
  (input as HTMLInputElement).value = "";
  input.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
  expect(done).toHaveBeenCalled();
});
