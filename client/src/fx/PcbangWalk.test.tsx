import { act, cleanup, render, screen } from "@testing-library/react";
import { LOOK_YAW, MAX_YAW, PcbangWalk, walkCamera, walkView, WALK_SEC } from "./PcbangWalk";

const gl = vi.hoisted(() => ({ ok: true }));
vi.mock("../scenes/SceneCanvas", () => ({
  SceneCanvas: (p: { label: string; fallback?: React.ReactNode }) => (gl.ok ? <div role="img" aria-label={p.label} /> : <>{p.fallback}</>),
}));

afterEach(() => {
  gl.ok = true;
  cleanup();
  vi.useRealTimers();
});

it("카메라는 걷고, 빈자리 앞에서 오른쪽으로 돌고, 멈춘다", () => {
  expect(walkCamera(0)).toEqual({ z: 0, pan: 0, bob: 0 });
  const mid = walkCamera(0.35);
  expect(mid.z).toBeGreaterThan(0);
  expect(mid.pan).toBe(0);
  expect(Math.abs(mid.bob)).toBeLessThanOrEqual(0.03);
  expect(walkCamera(0.7).pan).toBe(0);
  expect(walkCamera(0.85).pan).toBeCloseTo(1);
  const end = walkCamera(1);
  expect(end).toEqual({ ...walkCamera(0.9), bob: 0 });
});

it("마우스로는 조금만 둘러보고, 끝에서는 빈자리(오른쪽)를 본다", () => {
  const mid = walkView(0.3, { x: 1, y: 0 });
  expect(mid.yaw).toBeCloseTo(-LOOK_YAW);
  expect(walkView(1, { x: 0, y: 0 }).yaw).toBeCloseTo(-MAX_YAW);
  // 뒤를 돌아볼 수는 없다
  expect(Math.abs(walkView(1, { x: 1, y: 0 }).yaw)).toBeLessThan(Math.PI * 0.6);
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

it("장면을 그릴 수 없으면 기다리지 않고 끝난다", () => {
  gl.ok = false;
  const done = vi.fn();
  render(<PcbangWalk fx={1} onDone={done} />);
  expect(done).toHaveBeenCalled();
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

it("손님들의 고개는 문 쪽에서는 제각각이고, 안쪽에서는 한 박자다", async () => {
  const { nod } = await import("../scenes/pcbang");
  const at = (deep: number) => [3, 5, 7, 9].map((row) => Math.round(nod(4, row, 1, deep) * 1e4));
  expect(new Set(at(0)).size).toBeGreaterThan(2);
  expect(new Set(at(1)).size).toBe(1);
});
