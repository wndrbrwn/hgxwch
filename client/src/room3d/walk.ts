// 방 안을 걷고 보고 고르는 계산 (순수 함수), 창밖 발의 움직임.
import { forward, rayBox, slide, type Camera, type V3 } from "./engine";
import { BOUNDS, EYE, REACH, SOLIDS, SPOTS, type SpotId } from "./room";
import type { FeetMode } from "./strange";

export interface Keys {
  forward: number;
  side: number;
  turn: number;
}
export const WALK_MPS = 1.25;
export const TURN_RPS = 1.9;
export const PITCH_MAX = 1.1;

export function stepCamera(cam: Camera, k: Keys, dt: number): Camera {
  const yaw = cam.yaw - k.turn * TURN_RPS * dt;
  const n = Math.hypot(k.forward, k.side) || 1;
  const v = (WALK_MPS * dt) / Math.max(1, n);
  const dx = (-Math.sin(yaw) * k.forward + Math.cos(yaw) * k.side) * v;
  const dz = (-Math.cos(yaw) * k.forward - Math.sin(yaw) * k.side) * v;
  const [x, z] = slide(cam.pos[0], cam.pos[2], dx, dz, BOUNDS, SOLIDS);
  return { ...cam, pos: [x, cam.pos[1], z], yaw };
}
export const look = (cam: Camera, dx: number, dy: number, k = 0.0026): Camera => ({
  ...cam, yaw: cam.yaw - dx * k, pitch: Math.max(-PITCH_MAX, Math.min(PITCH_MAX, cam.pitch - dy * k)),
});
export function mix(a: Camera, b: Camera, t: number): Camera {
  const s = t * t * (3 - 2 * t);
  const l = (p: number, q: number) => p + (q - p) * s;
  // 짧은 쪽으로 돈다
  const d = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
  return { pos: [l(a.pos[0], b.pos[0]), l(a.pos[1], b.pos[1]), l(a.pos[2], b.pos[2])], yaw: a.yaw + d * s, pitch: l(a.pitch, b.pitch), fov: l(a.fov, b.fov) };
}

/** 그 물건 한가운데를 보는 자세. 자리는 그대로다 */
export function facing(cam: Camera, id: SpotId): Camera {
  const { min, max } = SPOTS.find((s) => s.id === id)!.box;
  const [x, y, z] = [0, 1, 2].map((k) => (min[k]! + max[k]!) / 2 - cam.pos[k]!) as [number, number, number];
  return { ...cam, yaw: Math.atan2(-x, -z), pitch: Math.max(-PITCH_MAX, Math.min(PITCH_MAX, Math.atan2(y, Math.hypot(x, z)))) };
}

/** 바닥에 있는 것을 볼 때: 그쪽으로 다가가 쪼그려 앉는다 */
export function crouched(cam: Camera, [x, z]: readonly [number, number]): Camera {
  const [dx, dz] = [cam.pos[0] - x, cam.pos[2] - z];
  const m = Math.hypot(dx, dz);
  const [ux, uz] = m > 0.05 ? [dx / m, dz / m] : [Math.sin(cam.yaw), Math.cos(cam.yaw)];
  return { ...cam, pos: [x + ux * CROUCH.away, CROUCH.eye, z + uz * CROUCH.away], yaw: Math.atan2(ux, uz), pitch: -Math.atan2(CROUCH.eye, CROUCH.away) };
}
const CROUCH = { eye: 0.42, away: 0.25 } as const;

/** 지금 보고 있는 물건. 가운데에 걸린 것이 먼저, 없으면 시선에서 가까운 것 (키보드만으로도 고를 수 있게) */
export function pick(cam: Camera): SpotId | null {
  const d: V3 = forward(cam.yaw, cam.pitch);
  let best: { id: SpotId; t: number } | null = null;
  for (const s of SPOTS) {
    const t = rayBox(cam.pos, d, s.box);
    if (t !== null && t <= REACH && (!best || t < best.t)) best = { id: s.id, t };
  }
  if (best) return best.id;
  const f = forward(cam.yaw, 0);
  let near: { id: SpotId; score: number } | null = null;
  for (const s of SPOTS) {
    if (s.id === "ceiling") continue; // 올려다보아야 고른다
    const cx = Math.max(s.box.min[0], Math.min(s.box.max[0], cam.pos[0]));
    const cz = Math.max(s.box.min[2], Math.min(s.box.max[2], cam.pos[2]));
    const mx = (s.box.min[0] + s.box.max[0]) / 2 - cam.pos[0];
    const mz = (s.box.min[2] + s.box.max[2]) / 2 - cam.pos[2];
    const dist = Math.hypot(cx - cam.pos[0], cz - cam.pos[2]);
    const m = Math.hypot(mx, mz) || 1;
    const dot = (mx * f[0] + mz * f[2]) / m;
    if (dist > 1.25 || dot < 0.88) continue;
    const score = dot - dist * 0.1;
    if (!near || score > near.score) near = { id: s.id, score };
  }
  return near?.id ?? null;
}

/** 걷는 동안의 눈높이. 아주 조금만 흔들린다 */
export const bobbed = (walked: number) => EYE + Math.sin(walked * 7.5) * 0.012;

// ---------------------------------------------------------------- 창밖 발

export const FEET_FROM = 2.7;
export const FEET_TO = -1;
export const FEET_MPS = 0.85;
export const STOP_X = 0.95;
export const STOP_SEC = 9;
export const PASS_SEC = (FEET_FROM - FEET_TO) / FEET_MPS;
/** 한 사람이 지나가고 다음 사람까지 (초) */
export const FEET_EVERY = 52;
const STRIDE = 0.62;

export interface Foot {
  x: number;
  y: number;
  /** 창 쪽을 보고 서 있다 */
  facing: boolean;
}
/** t초일 때 창밖의 두 발. 아무도 없으면 null. 오른쪽에서 왼쪽으로, 다음 사람은 반대로 */
export function feetAt(mode: FeetMode, t: number): { feet: [Foot, Foot]; dir: 1 | -1; moving: boolean } | null {
  if (mode === "none") return null;
  if (mode === "stand") return { feet: [{ x: 0.86, y: 0, facing: true }, { x: 1.03, y: 0, facing: true }], dir: -1, moving: false };
  const n = Math.floor(t / FEET_EVERY);
  const dir = n % 2 === 0 ? -1 : 1;
  let u = t - n * FEET_EVERY - 6; // 켜자마자 지나가지 않는다
  if (u < 0) return null;
  let moving = true;
  if (mode === "stop") {
    const at = (dir === -1 ? FEET_FROM - STOP_X : STOP_X - FEET_TO) / FEET_MPS;
    if (u > at && u < at + STOP_SEC) {
      u = at;
      moving = false;
    } else if (u >= at + STOP_SEC) u -= STOP_SEC;
  }
  if (u > PASS_SEC) return null;
  const x = dir === -1 ? FEET_FROM - u * FEET_MPS : FEET_TO + u * FEET_MPS;
  const foot = (o: number): Foot => {
    if (!moving) return { x: x + o * 0.12 * dir, y: 0, facing: false };
    // 디딘 동안은 땅에 붙어 있고 드는 동안 앞으로 나간다
    const p = (((u * FEET_MPS) / STRIDE + o) % 2) / 2;
    const swing = p > 0.5 ? (p - 0.5) * 2 : 0;
    const back = p <= 0.5 ? p * 2 : 1 - swing;
    return { x: x + dir * STRIDE * (0.5 - back), y: Math.sin(swing * Math.PI) * 0.07, facing: false };
  };
  return { feet: [foot(0), foot(1)], dir, moving };
}
/** 창 안에서 보이는가 */
export const inWindow = (x: number) => x > 0.35 && x < 1.55;
