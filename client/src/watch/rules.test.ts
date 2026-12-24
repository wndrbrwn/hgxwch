import { expect, test } from "vitest";
import { rng } from "../room3d/engine";
import { distance, inView, start, step, TUNE, type Input, type Watch } from "./rules";

const VIEW = { halfX: 0.77, halfY: 0.5 };
const still = (s: Watch, more: Partial<Input> = {}): Input => ({ forward: 0, side: 0, yaw: s.yaw, pitch: 0, use: false, ...VIEW, ...more });
const DT = 1 / 30;

/** 자동 플레이. every초마다 통로 양쪽을 돌아본다. 가까이 있으면 사라질 때까지 본다. null이면 한 번도 안 돌아본다 */
function bot(seed: number, every: number | null, lesson: boolean): Watch {
  const r = rng(seed);
  let s = start(r, lesson);
  let since = 0;
  let looks: number[] = [];
  let look = 0;
  while (s.phase === "play" && s.time < 600) {
    since += DT;
    const next = [...s.lit].map((k) => k.split(":").map(Number) as [number, number]).sort((a, b) => Math.abs(-a[1] - s.z) - Math.abs(-b[1] - s.z))[0];
    if (every !== null && since > every && !looks.length) [looks, look] = [[0, Math.PI], 0];
    let want: number;
    let [forward, use] = [0, false];
    if (looks.length) {
      want = looks[0]!;
      if (s.seen && distance(s) < 5) look = 0;
      else if (Math.abs(Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw))) < 0.1 && (look += DT) > 0.35) [looks, look, since] = [looks.slice(1), 0, 0];
    } else {
      const z = next ? -next[1] : -16.4;
      if (Math.abs(z - s.z) > 0.25) {
        want = z < s.z ? 0 : Math.PI;
        forward = 1;
      } else {
        want = next && next[0] < 0 ? Math.PI / 2 : -Math.PI / 2;
        use = true;
      }
    }
    const turn = Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw));
    const yaw = s.yaw + Math.sign(turn) * Math.min(Math.abs(turn), 4.5 * DT);
    s = step(s, still(s, { yaw, forward: Math.abs(turn) < 0.3 ? forward : 0, use }), DT, r);
  }
  return s;
}
const runs = (every: number | null, lesson = false) => {
  const all = Array.from({ length: 200 }, (_, i) => bot(i + 1, every, lesson));
  return { win: all.filter((s) => s.phase === "out").length / 200, sec: all.map((s) => s.time).sort((a, b) => a - b)[100]!, stuck: all.filter((s) => s.phase === "play").length };
};

test("보고 있으면 움직이지 않고, 안 보면 다가온다", () => {
  const s: Watch = { ...start(rng(1)), z: -5, lit: ["1:3"], it: { x: 0, z: -9 } };
  expect(step(s, still(s), DT, rng(1)).it).toEqual({ x: 0, z: -9 });
  expect(step(s, still(s, { yaw: Math.PI }), DT, rng(1)).it!.z).toBeGreaterThan(-9);
});

test("바닥을 보고 있으면 멀리 있는 손님은 보는 것이 아니다", () => {
  expect(inView({ x: 0, z: 0, yaw: 0, pitch: -1.1 }, { x: 0, z: -8 }, VIEW.halfX, VIEW.halfY)).toBe(false);
});

test("오래 보면 사라졌다가, 안 보는 곳에 다시 나타난다", () => {
  let s: Watch = { ...start(rng(2)), z: -8, taught: true, lit: ["1:3"], it: { x: 0, z: -11 } };
  for (let t = 0; t < TUNE.stare + TUNE.dim + 0.1; t += DT) s = step(s, still(s), DT, rng(2));
  expect(s.it).toBeNull();
  while (!s.it) s = step(s, still(s), DT, rng(2));
  expect(s.it.z).toBeGreaterThan(s.z); // 앞을 보고 있으니 뒤쪽이다
  expect(distance(s)).toBeGreaterThan(3);
});

test("배우는 판에서는 한 번 사라지게 하기 전까지 앞에 멈춰 설 뿐 잡지 않는다", () => {
  let s = start(rng(3));
  for (let t = 0; t < 40; t += DT) s = step(s, still(s, { yaw: Math.PI }), DT, rng(3));
  expect(s.phase).toBe("play");
  expect(distance(s)).toBeCloseTo(TUNE.lesson, 0);
  s = step(s, still(s, { yaw: 0 }), DT, rng(3));
  expect(s.taught).toBe(true);
  while (s.it) s = step(s, still(s), DT, rng(3)); // 계속 쳐다본다
  const r = rng(4);
  for (let t = 0; t < 60 && s.phase === "play"; t += DT) s = step(s, still(s, { yaw: Math.PI / 2 }), DT, r); // 벽만 본다
  expect(s.phase).toBe("caught");
  expect(s.crept).toBeGreaterThan(0.7);
});

test("돌아보지 않으면 거의 지고, 자주 돌아보면 이길 수 있다. 끝나지 않는 판은 없다", () => {
  const [never, late, often, wary] = [runs(null), runs(7), runs(3.5), runs(2.5)];
  if (process.env.WATCH_STATS) process.stderr.write(`${JSON.stringify({ never, "7s": late, "5s": runs(5), "3.5s": often, "2.5s": wary, first35: runs(3.5, true), first7: runs(7, true) })}\n`);
  expect(never.win).toBeLessThan(0.15);
  expect(often.win).toBeGreaterThan(0.6);
  expect(never.stuck + late.stuck + often.stuck + wary.stuck).toBe(0);
}, 60_000);
