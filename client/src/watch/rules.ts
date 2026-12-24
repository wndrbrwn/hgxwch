// 문 닫은 PC방 시험판의 규칙 (순수 함수). 모니터 일곱 대를 끄고 뒷문으로 나간다.
// 손님 하나가 남아 있다. 보고 있으면 멈춰 있고, 안 보면 다가온다. 오래 보면 어두워졌다가 자리를 옮긴다.
import { slide, type Rect } from "../room3d/engine";

/** 손보는 숫자는 모두 여기 */
export const TUNE = {
  monitors: 7,
  walk: 1.7,
  /** 모니터 하나를 끄는 데 누르고 있는 시간 (초) */
  hold: 1.5,
  /** 손님이 걷는 빠르기: 처음, 한 대 끌 때마다 더하는 값 (m/s) */
  itSpeed: 0.62,
  itSpeedPerOff: 0.13,
  /** 이만큼 보고 있으면 어두워지기 시작한다 (초) */
  stare: 3.5,
  dim: 1.4,
  /** 사라져 있는 시간 (초) */
  goneMin: 1.5,
  goneMax: 4.5,
  /** 다시 나타날 때 떨어져 있는 거리 (m) */
  farMin: 5,
  farMax: 8,
  catchAt: 0.75,
  /** 이보다 가까우면 발소리가 멎는다 */
  hush: 2.4,
} as const;

export const ROWS = [3, 5, 7, 9, 11, 13, 15] as const;
export const SEATS: readonly string[] = ROWS.flatMap((r) => [`-1:${r}`, `1:${r}`]);
export const EYE = 1.52;
export const AISLE: Rect = { x0: -0.85, x1: 0.85, z0: -16.45, z1: 1.2 };
const BODY = 0.18;
const EXIT_Z = -15.9;
/** 모니터 화면까지의 옆 거리 (통로 가운데에서) */
export const SCREEN_X = 1.8;

export type Phase = "play" | "caught" | "out";
export interface Watch {
  phase: Phase;
  time: number;
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  /** 켜져 있는 자리 */
  lit: readonly string[];
  target: string | null;
  /** 지금 끄는 정도 0~1 */
  held: number;
  it: { x: number; z: number } | null;
  /** 없는 동안 남은 시간 */
  gone: number;
  seen: boolean;
  seenFor: number;
  /** 방이 어두워진 정도 0~1 */
  dim: number;
  /** 손님이 걸은 거리 (발소리용) */
  walked: number;
}
export interface Input {
  forward: number;
  side: number;
  yaw: number;
  pitch: number;
  use: boolean;
  /** 화면 반각: 가로, 세로 (라디안) */
  halfX: number;
  halfY: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const bearing = (dx: number, dz: number) => Math.atan2(-dx, -dz);

export function start(rand: () => number): Watch {
  const pool = [...SEATS];
  const lit: string[] = [];
  while (lit.length < TUNE.monitors) lit.push(...pool.splice(Math.floor(rand() * pool.length), 1));
  return { phase: "play", time: 0, x: 0, z: 0.7, yaw: 0, pitch: -0.05, lit, target: null, held: 0, it: null, gone: 1, seen: false, seenFor: 0, dim: 0, walked: 0 };
}

export const offCount = (s: Watch) => TUNE.monitors - s.lit.length;
export const distance = (s: Watch) => (s.it ? Math.hypot(s.it.x - s.x, s.it.z - s.z) : Infinity);
/** 손님이 있는 쪽. 음수면 왼쪽 */
export const panOf = (s: Watch) => (s.it ? -Math.sin(wrap(bearing(s.it.x - s.x, s.it.z - s.z) - s.yaw)) : 0);

/** 그 자리에 선 사람의 몸이 화면에 조금이라도 걸리는가 */
export function inView(s: Pick<Watch, "x" | "z" | "yaw" | "pitch">, p: { x: number; z: number }, halfX: number, halfY: number): boolean {
  const [dx, dz] = [p.x - s.x, p.z - s.z];
  const d = Math.max(0.05, Math.hypot(dx, dz));
  if (Math.abs(wrap(bearing(dx, dz) - s.yaw)) > halfX + Math.atan(0.2 / d)) return false;
  return Math.atan(0.3 / d) > s.pitch - halfY && Math.atan(-EYE / d) < s.pitch + halfY;
}

/** 지금 손이 닿는 켜진 모니터 */
export function aimed(s: Watch): string | null {
  let best: string | null = null;
  let least = 0.42;
  for (const k of s.lit) {
    const [side, row] = k.split(":").map(Number) as [number, number];
    const [dx, dz] = [side * SCREEN_X - s.x, -row - s.z];
    if (Math.hypot(dx, dz) > 2.6 || Math.abs(dz) > 0.9) continue;
    const off = Math.abs(wrap(bearing(dx, dz) - s.yaw));
    if (off < least) [best, least] = [k, off];
  }
  return best;
}

export function step(prev: Watch, i: Input, dt: number, rand: () => number): Watch {
  if (prev.phase !== "play") return prev;
  const s: Watch = { ...prev, time: prev.time + dt, yaw: i.yaw, pitch: i.pitch, it: prev.it && { ...prev.it } };
  const n = Math.max(1, Math.hypot(i.forward, i.side));
  const v = (TUNE.walk * dt) / n;
  [s.x, s.z] = slide(s.x, s.z, (-Math.sin(s.yaw) * i.forward + Math.cos(s.yaw) * i.side) * v, (-Math.cos(s.yaw) * i.forward - Math.sin(s.yaw) * i.side) * v, AISLE, [], BODY);

  const target = aimed(s);
  s.held = i.use && target && target === s.target ? s.held + dt / TUNE.hold : 0;
  s.target = target;
  if (s.held >= 1) {
    s.lit = s.lit.filter((k) => k !== target);
    s.held = 0;
    s.target = null;
  }
  if (!s.lit.length && s.z < EXIT_Z) return { ...s, phase: "out" };

  // 첫 모니터를 끄기 전에는 아무도 없다
  if (!s.it) {
    s.dim = Math.max(0, s.dim - dt / TUNE.dim);
    s.seen = false;
    if (offCount(s) === 0) return s;
    s.gone -= dt;
    if (s.gone > 0) return s;
    const d = TUNE.farMin + rand() * (TUNE.farMax - TUNE.farMin);
    // 보는 앞에서는 나타나지 않는다. 양쪽 다 되면 아무 쪽이나
    const spots = [s.z + d, s.z - d].map((z) => ({ x: 0, z: clamp(z, AISLE.z0 + 0.3, AISLE.z1 - 0.3) }))
      .filter((p) => Math.abs(p.z - s.z) > 3.2 && !inView(s, p, i.halfX, i.halfY));
    if (spots.length) {
      s.it = spots[Math.floor(rand() * spots.length)]!;
      s.seenFor = 0;
    }
    return s;
  }

  s.seen = inView(s, s.it, i.halfX, i.halfY);
  if (s.seen) {
    s.seenFor += dt;
    s.dim = clamp((s.seenFor - TUNE.stare) / TUNE.dim, 0, 1);
    if (s.dim >= 1) {
      s.it = null;
      s.gone = TUNE.goneMin + rand() * (TUNE.goneMax - TUNE.goneMin);
    }
    return s;
  }
  s.seenFor = Math.max(0, s.seenFor - dt);
  s.dim = Math.max(0, s.dim - dt / TUNE.dim);
  const d = distance(s);
  if (d <= TUNE.catchAt) return { ...s, phase: "caught" };
  const go = Math.min(d, (TUNE.itSpeed + TUNE.itSpeedPerOff * offCount(s)) * dt);
  s.it.x += ((s.x - s.it.x) / d) * go;
  s.it.z += ((s.z - s.it.z) / d) * go;
  s.walked += go;
  return s;
}
