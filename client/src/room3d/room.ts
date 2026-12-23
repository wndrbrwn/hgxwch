// 주인공의 반지하 방: 크기, 물건 자리, 만질 수 있는 것. 단위 m. 책상은 북쪽(-z) 벽, 방문은 등 뒤 남쪽 벽.
import type { BakeLight } from "./bake";
import { MeshBuilder, place, type Aabb, type Camera, type Rect, type Tile, type V3 } from "./engine";
import type { RoomTiles } from "./textures";

export const X = 1.8;
export const Z = 2;
export const H = 2.15;
/** 창: 북쪽 벽 오른쪽 위. 바깥 땅이 창턱 높이다 */
export const WIN = { x0: 0.42, x1: 1.42, y0: 1.24, y1: 1.76 };
export const GROUND_Y = WIN.y0 + 0.02;
/** 방문: 남쪽 벽. 경첩은 x1 쪽 */
export const DOOR = { x0: 0.75, x1: 1.5, y1: 1.9 };
/** 모니터 화면 (4:3) */
export const SCREEN: { c: V3; w: number; h: number } = { c: [0, 1.04, -1.5], w: 0.36, h: 0.27 };
export const EYE = 1.5;
export const FOV = 1.12;
/** 앉아서 볼 때는 더 넓게. 모니터 옆으로 방이 많이 보인다 */
export const DESK_FOV = 1.5;

export const BOUNDS: Rect = { x0: -X, z0: -Z, x1: X, z1: Z };
/** 걸을 수 없는 자리 */
export const SOLIDS: readonly Rect[] = [
  { x0: -0.95, z0: -2, x1: 0.68, z1: -1.32 }, // 책상
  { x0: 1.48, z0: -1.25, x1: 1.8, z1: 0.35 }, // 책꽂이
  { x0: -1.8, z0: 1.4, x1: -0.9, z1: 2 }, // 비닐 옷장
  { x0: 0.38, z0: 0.02, x1: 0.92, z1: 0.42 }, // 밥상
];

export type SpotId =
  | "computer" | "phone" | "memo" | "calendar" | "window" | "books" | "cassette" | "radio" | "door" | "boiler" | "light" | "ramen" | "bed" | "wardrobe" | "slips" | "poster" | "ceiling" | "sheet";
export interface Spot {
  id: SpotId;
  box: Aabb;
}
const spot = (id: SpotId, min: V3, max: V3): Spot => ({ id, box: { min, max } });
export const SPOTS: readonly Spot[] = [
  spot("computer", [-0.3, 0.7, -1.98], [0.3, 1.25, -1.3]),
  spot("phone", [-0.92, 0.72, -1.75], [-0.62, 0.9, -1.38]),
  spot("memo", [-1.14, 1.05, -2], [-0.58, 1.52, -1.94]),
  spot("poster", [-1.78, 0.95, -2], [-1.2, 1.8, -1.94]),
  spot("window", [WIN.x0 - 0.08, WIN.y0 - 0.08, -2.2], [WIN.x1 + 0.08, WIN.y1 + 0.08, -1.9]),
  spot("books", [1.48, 0, -1.25], [1.8, 0.92, 0.35]),
  // 한 대다. 왼쪽 반은 라디오, 오른쪽 반은 테이프
  spot("radio", [1.48, 0.92, -0.75], [1.8, 1.2, -0.43]),
  spot("cassette", [1.48, 0.92, -0.42], [1.8, 1.2, -0.1]),
  spot("calendar", [1.72, 1.2, 0.55], [1.8, 1.72, 1.05]),
  spot("door", [DOOR.x0, 0, 1.9], [DOOR.x1, DOOR.y1, 2.1]),
  spot("boiler", [0.42, 1.12, 1.92], [0.64, 1.32, 2]),
  spot("light", [0.46, 1.38, 1.92], [0.6, 1.52, 2]),
  spot("ramen", [0.38, 0.22, 0.02], [0.92, 0.6, 0.42]),
  spot("bed", [-1.8, 0, -0.75], [-0.85, 0.3, 1.25]),
  spot("wardrobe", [-1.8, 0, 1.4], [-0.9, 1.7, 2]),
  spot("slips", [-1.8, 0.9, -0.7], [-1.74, 1.75, 1.2]),
  spot("sheet", [-0.44, 0, 0.06], [0.06, 0.05, 0.44]),
  spot("ceiling", [-0.95, H - 0.03, -1.85], [1.25, H, -0.4]),
];
/** 바닥에 펴 둔 모의고사와 답안지의 한가운데. 책상에서 걸어오면 바로 읽히는 쪽이다 */
export const SHEET_AT: readonly [number, number] = [-0.2, 0.25];
/** 들여다볼 때 보는 곳: 답안지 쪽 */
export const CARD_AT: readonly [number, number] = [-0.31, 0.25];
/** 손이 닿는 거리 (눈에서). 창은 조금 멀어도 내다본다 */
export const REACH = 1.95;

/**
 * 앉아서 보는 카메라. DOM 통신 화면(cssH 높이)이 창(viewH)에서 차지하는 크기와 3D 모니터 화면이 꼭 겹치게 거리를 정한다.
 */
export function deskCamera(cssH: number, viewH: number): Camera {
  const frac = cssH > 0 && viewH > 0 ? Math.min(1, cssH / viewH) : 0.8;
  const d = SCREEN.h / 2 / (Math.tan(DESK_FOV / 2) * frac);
  return { pos: [SCREEN.c[0], SCREEN.c[1], SCREEN.c[2] + d], yaw: 0, pitch: 0, fov: DESK_FOV };
}
/** 누운 자리: 베개에서 천장과 창 쪽을 본다 */
export const LIE: Camera = { pos: [-1.33, 0.32, -0.3], yaw: -0.9, pitch: 0.55, fov: FOV };
/** 일어선 자리 */
export const STAND: Camera = { pos: [0.05, EYE, -0.95], yaw: 0, pitch: -0.25, fov: FOV };

/** 그림자를 굽는 빛 넷. Room.tsx의 lights 순서와 같다: 형광등, 모니터, 창밖 가로등, 문밖 */
export const LAMPS = { lamp: [0, 2.0, 0.1], monitor: [0, 1.04, -1.4], street: [1.15, 2.0, -2.75], hall: [1.1, 1.8, 2.7] } as const satisfies Record<string, V3>;
export const BAKE_LIGHTS: readonly BakeLight[] = [
  { pos: LAMPS.lamp, half: [0.55, 0.01, 0.07] },
  { pos: LAMPS.monitor, half: [0.17, 0.12, 0.01] },
  { pos: LAMPS.street, half: [0.16, 0.1, 0.1] },
  { pos: LAMPS.hall, half: [0.1, 0.05, 0.1] },
];

// ---------------------------------------------------------------- 쌓기

const FINE = 0.1;

/** 구멍 뚫린 북쪽·남쪽 벽 (구멍 둘레를 네 조각으로). 무늬는 벽 전체에서 이어진다 */
function holedWall(b: MeshBuilder, z: number, facing: 1 | -1, hole: { x0: number; x1: number; y0: number; y1: number }, tile: Tile) {
  const piece = (x0: number, x1: number, y0: number, y1: number) => {
    if (x1 - x0 < 0.001 || y1 - y0 < 0.001) return;
    const [l, r] = facing === 1 ? [x0, x1] : [x1, x0];
    const part: Tile = { ...tile, u: (facing * l) / WALL_M, v: -y1 / WALL_M };
    b.quad([l, y1, z], [r, y1, z], [r, y0, z], [l, y0, z], part, { size: WALL_M, cell: FINE });
  };
  piece(-X, hole.x0, 0, H);
  piece(hole.x1, X, 0, H);
  piece(hole.x0, hole.x1, 0, hole.y0);
  piece(hole.x0, hole.x1, hole.y1, H);
}
/** 벽지 한 장이 덮는 크기 (m) */
const WALL_M = 0.86;

export function buildShell(t: RoomTiles): MeshBuilder {
  const b = new MeshBuilder();
  const o = { size: WALL_M, cell: FINE };
  b.quad([-X, 0, -Z], [X, 0, -Z], [X, 0, Z], [-X, 0, Z], t.floor, { size: 0.95, cell: FINE, gloss: 0.42 });
  b.quad([-X, H, Z], [X, H, Z], [X, H, -Z], [-X, H, -Z], t.ceiling, { size: 0.6, cell: 0.14 });
  holedWall(b, -Z, 1, { x0: WIN.x0, x1: WIN.x1, y0: WIN.y0, y1: WIN.y1 }, t.wall);
  holedWall(b, Z, -1, { x0: DOOR.x0, x1: DOOR.x1, y0: 0, y1: DOOR.y1 }, t.wall);
  const wallV: Tile = { ...t.wall, v: -H / WALL_M };
  b.quad([X, H, -Z], [X, H, Z], [X, 0, Z], [X, 0, -Z], wallV, o);
  b.quad([-X, H, Z], [-X, H, -Z], [-X, 0, -Z], [-X, 0, Z], wallV, o);
  // 바깥벽 쪽 아래에 곰팡이
  const m = { cell: FINE };
  for (const [x0, x1] of [[-X, -0.95], [0.68, 1.24], [1.24, X]] as const) b.quad([x0, 0.86, -Z + 0.003], [x1, 0.86, -Z + 0.003], [x1, 0, -Z + 0.003], [x0, 0, -Z + 0.003], { ...t.mold, w: (x1 - x0) / 0.86 }, m);
  for (const z of [-0.28, -1.14]) b.quad([-X + 0.003, 0.86, z], [-X + 0.003, 0.86, z - 0.86], [-X + 0.003, 0, z - 0.86], [-X + 0.003, 0, z], t.mold, m);
  // 걸레받이와 천장 몰딩
  const trim = { size: 0.6, cell: 0.2, gloss: 0.2 };
  b.rbox([-X, 0, -Z], [X, 0.075, -Z + 0.018], 0.007, t.dark, trim);
  b.rbox([-X, 0, Z - 0.018], [DOOR.x0 - 0.06, 0.075, Z], 0.007, t.dark, trim);
  b.rbox([X - 0.018, 0, -Z], [X, 0.075, Z], 0.007, t.dark, trim);
  b.rbox([-X, 0, -Z], [-X + 0.018, 0.075, Z], 0.007, t.dark, trim);
  for (const z of [-Z, Z - 0.035]) b.rbox([-X, H - 0.045, z], [X, H, z + 0.035], 0.014, t.dark, trim);
  for (const x of [-X, X - 0.035]) b.rbox([x, H - 0.045, -Z], [x + 0.035, H, Z], 0.014, t.dark, trim);
  // 창: 벽 두께, 문틀, 두 짝 유리의 살, 창턱, 바깥 쇠창살
  const w = WIN;
  const f = { size: 0.6, cell: 0.12, gloss: 0.15 };
  b.rbox([w.x0 - 0.06, w.y0 - 0.05, -Z - 0.2], [w.x1 + 0.06, w.y0, -Z + 0.06], 0.008, t.dark, f);
  b.rbox([w.x0 - 0.06, w.y1, -Z - 0.2], [w.x1 + 0.06, w.y1 + 0.05, -Z + 0.03], 0.008, t.dark, f);
  for (const x of [w.x0 - 0.06, w.x1]) b.rbox([x, w.y0 - 0.02, -Z - 0.2], [x + 0.06, w.y1 + 0.02, -Z + 0.03], 0.008, t.dark, f);
  const mid = (w.x0 + w.x1) / 2;
  for (const [x0, x1, z] of [[w.x0, mid + 0.02, -Z - 0.07], [mid - 0.02, w.x1, -Z - 0.1]] as const) {
    for (const y of [w.y0, w.y1 - 0.035]) b.rbox([x0, y, z - 0.012], [x1, y + 0.035, z + 0.012], 0.005, t.metal, f);
    for (const x of [x0, x1 - 0.032]) b.rbox([x, w.y0, z - 0.012], [x + 0.032, w.y1, z + 0.012], 0.005, t.metal, f);
  }
  for (let x = w.x0 + 0.07; x < w.x1; x += 0.125) b.limb([x, w.y0 - 0.03, -Z - 0.18], [x, w.y1 + 0.03, -Z - 0.18], 0.0075, 0.0075, t.metal, { tint: [0.42, 0.36, 0.34] });
  for (const y of [w.y0 + 0.1, w.y1 - 0.1]) b.rbox([w.x0 - 0.05, y, -Z - 0.186], [w.x1 + 0.05, y + 0.014, -Z - 0.174], 0.003, t.metal, { tint: [0.42, 0.36, 0.34] });
  // 문틀
  b.rbox([DOOR.x0 - 0.06, 0, Z - 0.022], [DOOR.x0, DOOR.y1 + 0.06, Z + 0.1], 0.008, t.dark, f);
  b.rbox([DOOR.x1, 0, Z - 0.022], [DOOR.x1 + 0.06, DOOR.y1 + 0.06, Z + 0.1], 0.008, t.dark, f);
  b.rbox([DOOR.x0 - 0.06, DOOR.y1, Z - 0.022], [DOOR.x1 + 0.06, DOOR.y1 + 0.06, Z + 0.1], 0.008, t.dark, f);
  b.rbox([DOOR.x0, 0, Z - 0.01], [DOOR.x1, 0.022, Z + 0.1], 0.006, t.dark, f);
  // 바깥 골목: 눈 깔린 땅, 가로등 받은 담벼락
  b.quad([-2.5, GROUND_Y - 0.02, -3.6], [4.5, GROUND_Y - 0.02, -3.6], [4.5, GROUND_Y - 0.02, -Z - 0.2], [-2.5, GROUND_Y - 0.02, -Z - 0.2], t.snow, { size: 0.9, glow: 0.7, tint: [0.95, 0.72, 0.52] });
  b.quad([-2.5, 4.2, -3.6], [4.5, 4.2, -3.6], [4.5, GROUND_Y - 0.02, -3.6], [-2.5, GROUND_Y - 0.02, -3.6], t.alley, { size: 1.5, glow: 0.8, cell: 1, tint: [0.92, 0.74, 0.6] });
  // 문밖: 어두운 부엌 겸 현관
  const dim = { size: WALL_M, cell: 0.2, tint: [0.62, 0.6, 0.56] as V3 };
  b.quad([0.3, 0, Z + 0.1], [1.8, 0, Z + 0.1], [1.8, 0, Z + 1.5], [0.3, 0, Z + 1.5], t.concrete, { size: 0.8, cell: 0.15 });
  b.quad([1.8, 2.1, Z + 1.5], [0.3, 2.1, Z + 1.5], [0.3, 0, Z + 1.5], [1.8, 0, Z + 1.5], t.wall, dim);
  b.quad([1.8, 2.1, Z + 0.1], [1.8, 2.1, Z + 1.5], [1.8, 0, Z + 1.5], [1.8, 0, Z + 0.1], t.wall, dim);
  b.quad([0.3, 2.1, Z + 1.5], [0.3, 2.1, Z + 0.1], [0.3, 0, Z + 0.1], [0.3, 0, Z + 1.5], t.wall, dim);
  b.quad([0.3, 2.1, Z + 1.5], [1.8, 2.1, Z + 1.5], [1.8, 2.1, Z + 0.1], [0.3, 2.1, Z + 0.1], t.ceiling, dim);
  // 신발장 위에 신발 두 켤레
  b.rbox([0.8, 0, Z + 1.14], [1.6, 0.34, Z + 1.48], 0.012, t.dark, f);
  shoePair(b, t, 0.95, 0.34, Z + 1.31, [0.8, 0.8, 0.84]);
  shoePair(b, t, 1.26, 0.34, Z + 1.31, [0.5, 0.2, 0.22]);
  return b;
}

function shoePair(b: MeshBuilder, t: RoomTiles, x: number, y: number, z: number, tint: V3) {
  for (const dx of [0, 0.115]) {
    const cx = x + dx + 0.04;
    b.rbox([cx - 0.04, y, z - 0.125], [cx + 0.04, y + 0.018, z + 0.125], 0.006, t.cloth, { tint: [0.24, 0.22, 0.2] });
    b.sheet(6, 6, (s, v) => {
      const a = s * Math.PI;
      const k = v < 0.45 ? 0.045 + Math.sin(v * 3.4) * 0.012 : 0.075;
      return [cx - Math.cos(a) * 0.038 * (0.75 + 0.25 * Math.sin(Math.min(1, v * 2.4) * 1.57)), y + 0.018 + Math.sin(a) * k, z - 0.12 + v * 0.24];
    }, t.cloth, { tint });
  }
}

export function buildFurniture(t: RoomTiles): MeshBuilder {
  const b = new MeshBuilder();
  const woodO = { size: 0.7, cell: 0.12, gloss: 0.22 };
  const plasticO = { cell: 0.12, gloss: 0.3 };
  // 책상: 상판, 옆판, 서랍
  b.rbox([-0.95, 0.695, -1.97], [0.68, 0.73, -1.34], 0.007, t.desk, woodO);
  for (const x of [-0.93, 0.62]) b.rbox([x, 0, -1.95], [x + 0.035, 0.695, -1.37], 0.005, t.desk, woodO);
  b.rbox([-0.9, 0.3, -1.95], [0.62, 0.66, -1.935], 0.004, t.desk, woodO);
  b.rbox([0.24, 0.08, -1.92], [0.62, 0.68, -1.38], 0.006, t.desk, woodO);
  for (const y of [0.47, 0.27, 0.1]) {
    b.rbox([0.255, y, -1.385], [0.605, y + (y > 0.4 ? 0.19 : 0.17), -1.362], 0.007, t.desk, { ...woodO, tint: [1.08, 1.04, 1] });
    b.limb([0.39, y + 0.12, -1.35], [0.47, y + 0.12, -1.35], 0.006, 0.006, t.metal, { gloss: 0.7 });
  }
  // 누운 본체
  b.rbox([-0.22, 0.735, -1.95], [0.22, 0.83, -1.5], 0.007, { all: t.beige, front: t.pc, left: t.vents, right: t.vents }, plasticO);
  // 모니터: 앞테, 들어간 유리, 뒤로 좁아지는 몸통, 받침
  const { c, w, h } = SCREEN;
  const m = 0.03;
  const [x0, x1, y0, y1, zf] = [c[0] - w / 2 - m, c[0] + w / 2 + m, c[1] - h / 2 - m - 0.015, c[1] + h / 2 + m, c[2] + 0.014];
  b.rbox([x0, y1 - m, c[2] - 0.05], [x1, y1, zf], 0.008, t.beige, plasticO);
  b.rbox([x0, y0, c[2] - 0.05], [x1, y0 + m + 0.015, zf], 0.008, { all: t.beige, front: t.bezel }, plasticO);
  b.rbox([x0, y0 + m, c[2] - 0.05], [x0 + m, y1 - m * 0.6, zf], 0.008, t.beige, plasticO);
  b.rbox([x1 - m, y0 + m, c[2] - 0.05], [x1, y1 - m * 0.6, zf], 0.008, t.beige, plasticO);
  const back = (k: number, z: number): readonly [V3, V3, V3, V3] => {
    const cy = (y0 + y1) / 2;
    return [[(x0 + 0.01) * k, cy + (y1 - 0.01 - cy) * k, z], [(x1 - 0.01) * k, cy + (y1 - 0.01 - cy) * k, z], [(x1 - 0.01) * k, cy + (y0 + 0.02 - cy) * k, z], [(x0 + 0.01) * k, cy + (y0 + 0.02 - cy) * k, z]];
  };
  const rings = [back(1, c[2] - 0.05), back(0.97, c[2] - 0.17), back(0.66, c[2] - 0.38)] as const;
  for (let i = 0; i < 2; i++) {
    const [a, d] = [rings[i]!, rings[i + 1]!];
    const face = i === 0 ? t.beige : t.vents;
    b.quad(d[0], d[1], a[1], a[0], face, plasticO); // 위
    b.quad(d[0], a[0], a[3], d[3], face, plasticO); // 왼쪽
    b.quad(a[1], d[1], d[2], a[2], face, plasticO); // 오른쪽
  }
  b.quad(rings[2][1], rings[2][0], rings[2][3], rings[2][2], t.vents, plasticO);
  // 유리: 스스로 빛나는 통신 화면. 살짝 볼록하다
  b.sheet(10, 8, (s, v) => [c[0] + (s - 0.5) * w, c[1] + (0.5 - v) * h, c[2] - 0.004 * ((s * 2 - 1) ** 2 + (v * 2 - 1) ** 2)], t.screen, { glow: 1 });
  // 자판(받침 + 비스듬한 글쇠판), 마우스와 줄, 깔개
  b.at(place(0, 0.73, -1.415, 0.03), () => {
    b.rbox([-0.235, 0, -0.08], [0.235, 0.018, 0.08], 0.006, t.beige, plasticO);
    b.sheet(8, 3, (s, v) => [(s - 0.5) * 0.452, 0.036 - v * 0.016 + Math.sin(v * Math.PI) * -0.003, -0.074 + v * 0.146], t.keyboard, { gloss: 0.25 });
    b.quad([0.226, 0.036, -0.074], [-0.226, 0.036, -0.074], [-0.226, 0.016, -0.078], [0.226, 0.016, -0.078], t.beige, plasticO);
  });
  b.rbox([0.27, 0.73, -1.52], [0.47, 0.734, -1.36], 0.002, t.chair, { cell: 0.1 });
  b.at(place(0.36, 0.734, -1.43, -0.2), () => b.sheet(8, 8, (s, v) => [(s - 0.5) * 0.058, Math.pow(Math.max(0, Math.sin(s * Math.PI) * Math.sin(Math.min(1, v * 1.15) * Math.PI * 0.94)), 0.45) * 0.03, -0.05 + v * 0.1], t.beige, plasticO));
  b.cord([[0.35, 0.742, -1.48], [0.31, 0.737, -1.6], [0.25, 0.737, -1.72], [0.23, 0.737, -1.9]], 0.0025, t.beige);
  // 공책: 펼쳐서 엎어 둔 듯 휘었다. 볼펜
  b.at(place(0.52, 0.731, -1.68, 0.25), () => {
    b.rbox([-0.11, 0, -0.14], [0.11, 0.012, 0.14], 0.003, t.linen, { cell: 0.1 });
    b.sheet(6, 6, (s, v) => [(s - 0.5) * 0.21, 0.0135 + (s > 0.75 ? (s - 0.75) ** 2 * 0.28 : 0), -0.135 + v * 0.27], t.slip);
    b.limb([-0.03, 0.021, 0.05], [0.07, 0.02, -0.05], 0.0045, 0.0035, t.fruit, { tint: [0.25, 0.5, 2.6], gloss: 0.5 });
  });
  // 전화기: 경사진 몸통, 수화기, 꼬불꼬불한 줄
  b.at(place(-0.77, 0.73, -1.58, 0.18), () => {
    const side = { tint: [0.7, 0.18, 0.16] as V3, gloss: 0.4 };
    b.rbox([-0.1, 0, -0.12], [0.1, 0.028, 0.12], 0.008, t.cloth, side);
    b.sheet(6, 6, (s, v) => [(s - 0.5) * 0.19, 0.066 - v * 0.034, -0.112 + v * 0.224], t.phone, { gloss: 0.4 });
    b.quad([0.095, 0.066, -0.112], [-0.095, 0.066, -0.112], [-0.095, 0.02, -0.116], [0.095, 0.02, -0.116], t.cloth, side);
    b.quad([-0.095, 0.066, -0.112], [-0.095, 0.032, 0.112], [-0.095, 0.02, 0.112], [-0.095, 0.02, -0.112], t.cloth, side);
    b.quad([0.095, 0.032, 0.112], [0.095, 0.066, -0.112], [0.095, 0.02, -0.112], [0.095, 0.02, 0.112], t.cloth, side);
    b.limb([-0.09, 0.094, -0.07], [0.09, 0.094, -0.07], 0.016, 0.016, t.cloth, side, 8);
    for (const x of [-0.092, 0.092]) b.limb([x, 0.1, -0.07], [x, 0.064, -0.07], 0.029, 0.031, t.cloth, side, 9);
  });
  const curl: V3[] = [];
  for (let i = 0; i <= 44; i++) curl.push([-0.86 - Math.sin(i / 44 * 3.1) * 0.05 + Math.cos(i * 1.9) * 0.008, 0.742 + Math.sin(i * 1.9) * 0.008, -1.62 + (i / 44) * 0.2]);
  b.cord(curl, 0.0025, t.cloth, { tint: [0.62, 0.16, 0.14] });
  // 전화선과 모뎀 줄: 책상 뒤로 넘어가 바닥 콘센트까지
  b.cord([[-0.8, 0.74, -1.7], [-0.62, 0.735, -1.86], [-0.4, 0.735, -1.93], [-0.22, 0.75, -1.94]], 0.003, t.chair);
  b.cord([[-0.1, 0.78, -1.96], [-0.16, 0.6, -1.975], [-0.5, 0.2, -1.97], [-0.98, 0.05, -1.95], [-1.06, 0.03, -1.9]], 0.004, t.chair);
  b.cord([[0.05, 0.78, -1.96], [0.0, 0.5, -1.975], [-0.42, 0.12, -1.96], [-1.0, 0.03, -1.86]], 0.004, t.beige);
  b.rbox([-1.22, 0, -1.93], [-0.96, 0.035, -1.85], 0.006, t.beige, plasticO);
  for (const x of [-1.05, -1.13]) b.rbox([x - 0.018, 0.035, -1.908], [x + 0.018, 0.07, -1.872], 0.006, t.chair, plasticO);
  // 책꽂이 두 칸
  b.rbox([1.47, 0.885, -1.25], [1.8, 0.92, 0.35], 0.006, t.desk, woodO);
  b.rbox([1.49, 0.44, -1.25], [1.8, 0.465, 0.35], 0.004, t.desk, woodO);
  b.rbox([1.49, 0.03, -1.25], [1.8, 0.05, 0.35], 0.004, t.desk, woodO);
  for (const z of [-1.25, -0.47, 0.32]) b.rbox([1.49, 0, z], [1.8, 0.885, z + 0.03], 0.004, t.desk, woodO);
  b.quad([1.79, 0.885, -1.25], [1.79, 0.885, 0.35], [1.79, 0, 0.35], [1.79, 0, -1.25], t.dark, woodO);
  const row = (y: number, za: number, zb: number, tint: V3, depth = 1.56) => {
    const o = { cell: 0.1, tint };
    b.quad([depth, y + 0.36, za], [depth, y + 0.36, zb], [depth, y, zb], [depth, y, za], t.books, o);
    b.quad([depth, y + 0.345, zb], [depth, y + 0.345, za], [1.78, y + 0.345, za], [1.78, y + 0.345, zb], t.linen, { ...o, tint: [0.62, 0.58, 0.48] });
  };
  row(0.465, -1.2, -0.48, [1, 1, 1]);
  row(0.465, -0.43, 0.3, [0.86, 0.9, 0.96], 1.58);
  row(0.05, -1.2, -0.48, [0.8, 0.76, 0.7]);
  b.rbox([1.54, 0.05, -0.38], [1.78, 0.3, 0.24], 0.02, t.wardrobe, { tint: [0.6, 0.55, 0.5], cell: 0.12 });
  // 책꽂이 위: 카세트 라디오, 눕혀 둔 문제집, 감기약
  b.at(place(1.65, 0.92, -0.42, -Math.PI / 2 + 0.08), () => {
    b.rbox([-0.23, 0.008, -0.065], [0.23, 0.17, 0.065], 0.014, { all: t.metal, front: t.radio }, { gloss: 0.45, tint: [0.72, 0.74, 0.78] });
    b.quad([-0.21, 0.158, 0.0655], [0.21, 0.158, 0.0655], [0.21, 0.016, 0.0655], [-0.21, 0.016, 0.0655], t.radio, { gloss: 0.4, cell: 0.1 });
    b.cord([[-0.19, 0.16, 0], [-0.19, 0.215, 0], [0.19, 0.215, 0], [0.19, 0.16, 0]], 0.007, t.metal, { gloss: 0.6 });
    b.limb([0.2, 0.17, -0.04], [0.33, 0.46, -0.06], 0.003, 0.0015, t.metal, { gloss: 0.9 });
  });
  for (const [i, tint] of ([[0, [0.7, 0.2, 0.18]], [1, [0.2, 0.32, 0.56]], [2, [0.8, 0.76, 0.6]]] as const)) b.at(place(1.65, 0.92 + i * 0.027, -0.98, 0.12 * (i - 1)), () => b.rbox([-0.1, 0, -0.14], [0.1, 0.025, 0.14], 0.004, t.cloth, { tint: tint as V3, gloss: 0.3 }));
  b.rbox([1.6, 0.92, 0.08], [1.66, 1.0, 0.17], 0.004, t.linen, { tint: [1, 1, 1.05] });
  // '쌤 곡' 테이프는 책상 위에 (act3 c_mod_familiar)
  b.at(place(-0.44, 0.73, -1.46, 0.3), () => {
    b.rbox([-0.055, 0, -0.035], [0.055, 0.012, 0.035], 0.003, t.chair, { gloss: 0.5 });
    b.quad([-0.052, 0.0125, -0.033], [0.052, 0.0125, -0.033], [0.052, 0.0125, 0.033], [-0.052, 0.0125, 0.033], t.cassette, { gloss: 0.3 });
  });
  bedding(b, t);
  // 비닐 옷장: 비닐이 쇠틀 사이로 우그러지고 지붕이 처졌다
  const dent = (s: number, v: number, amp: number) => Math.sin(s * 9.5 + v * 3) * Math.sin(v * 5 + 1) * amp;
  const vinyl = { gloss: 0.55, repeat: [1.6, 3] as const };
  b.sheet(16, 18, (s, v) => [-0.92 - s * 0.86 + 0, 1.62 - v * 1.6, 1.44 - 0.012 + dent(s, v, 0.014) * Math.sin(s * Math.PI)], t.wardrobe, { gloss: 0.55, repeat: [2, 3.6] });
  b.quad([-1.32, 1.6, 1.422], [-1.38, 1.6, 1.422], [-1.38, 0.05, 1.422], [-1.32, 0.05, 1.422], { ...t.wardrobeFront, u: 0.42, w: 0.16 }, { gloss: 0.5, cell: 0.2 });
  b.sheet(8, 18, (s, v) => [-0.92 + dent(s, v + 0.4, 0.013) * Math.sin(s * Math.PI), 1.62 - v * 1.6, 1.98 - s * 0.55], t.wardrobe, vinyl);
  b.sheet(10, 6, (s, v) => [-1.78 + s * 0.86, 1.62 - Math.sin(s * Math.PI) * Math.sin(v * Math.PI) * 0.05, 1.98 - (1 - v) * 0 - 0.55 * v], t.wardrobe, { gloss: 0.55, repeat: [2, 1] });
  b.at(place(-1.38, 1.6, 1.74, 0.08), () => {
    b.rbox([-0.23, 0, -0.18], [0.23, 0.25, 0.18], 0.005, t.linen, { tint: [0.78, 0.62, 0.42], cell: 0.12 });
    b.rbox([-0.03, 0.251, -0.18], [0.03, 0.253, 0.18], 0.0005, t.linen, { tint: [0.7, 0.6, 0.36], gloss: 0.5 });
  });
  // 못에 건 잠바
  b.limb([0.2, 1.72, 1.99], [0.2, 1.73, 1.94], 0.006, 0.006, t.metal);
  b.sheet(12, 12, (s, v) => [0.2 + (0.5 - s) * (0.16 + Math.min(1, v * 3.2) * 0.26 + Math.sin(v * 3) * 0.03), 1.73 - v * 0.74, 1.985 - 0.035 - Math.sin(s * Math.PI) * (0.05 + v * 0.03) - Math.sin(s * 19 + v * 2) * 0.012 * v], t.chair, { tint: [0.92, 1.02, 0.86], repeat: [1, 1.5] });
  // 밥상: 귤, 커피포트
  b.rbox([0.38, 0.225, 0.02], [0.92, 0.25, 0.42], 0.01, t.desk, { ...woodO, gloss: 0.45, tint: [1.12, 0.74, 0.56] });
  for (const [x, z] of [[0.42, 0.06], [0.88, 0.06], [0.42, 0.38], [0.88, 0.38]] as const) b.limb([x, 0.225, z], [x + (x > 0.6 ? 0.02 : -0.02), 0, z + (z > 0.2 ? 0.02 : -0.02)], 0.014, 0.011, t.dark, { gloss: 0.3 });
  b.cylinder(0.52, 0.25, 0.2, 0.072, 0.05, 0.15, t.metal, t.metal, { tint: [1.35, 1.36, 1.4], gloss: 1 }, 14);
  b.cylinder(0.52, 0.4, 0.2, 0.05, 0.018, 0.018, t.metal, t.chair, { tint: [1.35, 1.36, 1.4], gloss: 1 }, 14);
  b.cord([[0.57, 0.38, 0.2], [0.63, 0.375, 0.2], [0.64, 0.32, 0.2], [0.585, 0.29, 0.2]], 0.008, t.chair, { gloss: 0.4 });
  b.limb([0.465, 0.36, 0.2], [0.42, 0.39, 0.2], 0.014, 0.008, t.metal, { tint: [1.35, 1.36, 1.4], gloss: 1 });
  b.cord([[0.52, 0.262, 0.27], [0.5, 0.254, 0.36], [0.46, 0.2, 0.44], [0.44, 0.006, 0.52], [0.2, 0.006, 0.9], [-0.1, 0.006, 1.4], [-0.2, 0.02, 1.96]], 0.004, t.chair);
  for (const [x, z, r] of [[0.66, 0.34, 0.03], [0.72, 0.36, 0.028], [0.69, 0.31, 0.029]] as const) ball(b, x, 0.25 + r * 0.9, z, r, 0.86, t.fruit);
  b.sheet(6, 6, (s, v) => [0.8 + (s - 0.5) * 0.09, 0.254 + ((s - 0.5) ** 2 + (v - 0.5) ** 2) * 0.07, 0.36 + (v - 0.5) * 0.08], t.fruit, { tint: [1.1, 0.95, 0.8] });
  // 바닥에 펴 둔 모의고사와 답안지, 사인펜
  b.at(place(SHEET_AT[0], 0, SHEET_AT[1], Math.PI + 0.09), () => {
    for (const side of [-1, 1]) b.sheet(8, 4, (s, v) => [-0.075 + side * 0.075 + (s - 0.5) * 0.15, 0.007 + Math.sin((side < 0 ? 1 - s : s) * Math.PI) * 0.011, -0.1 + v * 0.2], side < 0 ? t.examLeft : t.examRight, { gloss: 0.05 });
    b.sheet(3, 8, (s, v) => [0.165 + (s - 0.5) * 0.13, 0.004 + (1 - v) ** 4 * 0.008, -0.13 + v * 0.26], t.sheet, { gloss: 0.12 });
    b.limb([0.09, 0.012, 0.145], [-0.035, 0.012, 0.165], 0.0055, 0.0045, t.chair, { gloss: 0.6 }, 8);
  });
  // 벽에 붙은 것: 할 일, 포스터, 달력. 종이 아래쪽이 들떴다
  const paper = (x: number, y: number, wd: number, ht: number, tile: Tile, tilt: number, lift: number) =>
    b.sheet(8, 8, (s, v) => [x + s * wd + v * tilt * ht, y - v * ht + s * tilt * wd, -Z + 0.006 + lift * v ** 3 * (0.4 + s * 0.6)], tile, { gloss: 0.05 });
  paper(-1.12, 1.51, 0.52, 0.44, t.memo, 0.03, 0.03);
  paper(-1.78, 1.78, 0.57, 0.8, t.poster, 0.012, 0.018);
  b.sheet(6, 8, (s, v) => [1.792 - 0.03 * v ** 2.4, 1.71 - v * 0.49, 0.56 + s * 0.48], t.calendar);
  b.limb([1.795, 1.735, 0.8], [1.77, 1.74, 0.8], 0.004, 0.006, t.metal, { gloss: 0.8 });
  // 조절기, 스위치, 콘센트
  b.rbox([0.43, 1.13, 1.965], [0.63, 1.3, 2], 0.008, t.beige, plasticO);
  b.quad([0.62, 1.29, 1.9645], [0.44, 1.29, 1.9645], [0.44, 1.14, 1.9645], [0.62, 1.14, 1.9645], t.boiler, { gloss: 0.3 });
  b.rbox([0.48, 1.39, 1.985], [0.58, 1.51, 2], 0.004, t.beige, plasticO);
  b.rbox([0.51, 1.42, 1.975], [0.55, 1.48, 1.99], 0.004, t.beige, { ...plasticO, tint: [1.1, 1.1, 1.05] });
  b.rbox([-0.25, 0.22, 1.985], [-0.15, 0.32, 2], 0.004, t.beige, plasticO);
  // 휴지통과 구긴 종이
  b.cylinder(1.0, 0, -1.72, 0.1, 0.13, 0.26, t.beige, null, { tint: [0.5, 0.66, 0.6], gloss: 0.3 }, 14);
  for (const [x, z, r] of [[0.98, -1.7, 0.05], [1.05, -1.76, 0.045], [0.88, -1.5, 0.035]] as const) ball(b, x, z > -1.6 ? r * 0.8 : 0.22, z, r, 0.8, t.linen, 0.3);
  return b;
}

/** 찌그러진 공 (귤, 구긴 종이). rough면 울퉁불퉁하다 */
function ball(b: MeshBuilder, x: number, y: number, z: number, r: number, flat: number, tile: Tile, rough = 0) {
  b.sheet(10, 6, (s, v) => {
    const [a, e] = [-s * Math.PI * 2, v * Math.PI];
    const k = r * (1 + rough * Math.sin(a * 3 + e * 5) * Math.sin(e));
    return [x + Math.cos(a) * Math.sin(e) * k, y + Math.cos(e) * k * flat, z + Math.sin(a) * Math.sin(e) * k];
  }, tile, { gloss: rough ? 0 : 0.35 });
}

/** 이부자리: 눌린 요, 움푹한 베개, 사람이 막 빠져나온 듯 부풀어 있는 담요 */
function bedding(b: MeshBuilder, t: RoomTiles) {
  const edge = (s: number, k = 0.1) => Math.min(1, Math.min(s, 1 - s) / k);
  const dome = (s: number, v: number, k = 0.1) => Math.sqrt(Math.max(0, Math.min(edge(s, k), edge(v, k * 0.7))));
  b.sheet(14, 24, (s, v) => [-1.77 + s * 0.9, dome(s, v, 0.05) * (0.075 + Math.sin(s * 8) * Math.sin(v * 13) * 0.006), -0.73 + v * 1.95], t.linen, { repeat: [2, 4], tint: [0.94, 0.92, 0.84] });
  b.sheet(14, 10, (s, v) => [-1.62 + s * 0.6, 0.07 + dome(s, v, 0.3) * (0.1 - 0.05 * Math.exp(-(((s - 0.5) ** 2) * 14 + ((v - 0.5) ** 2) * 14))), -0.68 + v * 0.34], t.linen, { repeat: [1.4, 1], tint: [1.04, 1, 0.94] });
  b.sheet(26, 30, (s, v) => {
    const body = Math.exp(-(((s - 0.52) / 0.24) ** 2)) * Math.min(1, v * 5) * 0.09;
    const wr = Math.sin(s * 17 + v * 6) * 0.012 + Math.sin(v * 21 - s * 9) * 0.01;
    const x = -1.85 + s * 1.04 + Math.sin(v * 4) * 0.02;
    const z = -0.24 + v * 1.44 + Math.sin(s * 5) * 0.03;
    const drape = dome(s, v, 0.09);
    return [Math.max(-X + 0.012, x), 0.012 + drape * (0.115 + body + wr), z];
  }, t.blanket, { repeat: [1.7, 2.3] });
}

/** 천장 형광등: 누런 등갓, 관 두 개, 당김줄. 켜짐은 따로 그린다 (빛남 면의 색을 못 바꾸니 메시를 두 벌) */
export function buildLamp(t: RoomTiles, on: boolean): MeshBuilder {
  const b = new MeshBuilder();
  b.rbox([-0.64, H - 0.06, -0.03], [0.64, H, 0.23], 0.012, t.beige, { tint: [0.92, 0.9, 0.84], gloss: 0.3 });
  const tube = on ? { glow: 1, tint: [1.75, 1.9, 1.7] as V3 } : { tint: [0.42, 0.43, 0.44] as V3, gloss: 0.6 };
  for (const z of [0.05, 0.15]) {
    b.limb([-0.57, H - 0.085, z], [0.57, H - 0.085, z], 0.016, 0.016, t.light, tube, 10);
    for (const x of [-0.6, 0.57]) b.rbox([x, H - 0.11, z - 0.02], [x + 0.03, H - 0.05, z + 0.02], 0.004, t.beige);
  }
  b.cord([[0.3, H - 0.06, 0.24], [0.302, H - 0.26, 0.24], [0.3, H - 0.4, 0.24]], 0.0018, t.linen);
  b.limb([0.3, H - 0.4, 0.24], [0.3, H - 0.43, 0.24], 0.006, 0.009, t.linen);
  return b;
}
/** 경첩이 원점인 방문 (닫힌 상태에서 -x 쪽으로 뻗는다). 앞면이 방 안쪽(-z) */
export function buildDoor(t: RoomTiles): MeshBuilder {
  const w = DOOR.x1 - DOOR.x0;
  const b = new MeshBuilder().rbox([-w, 0.012, 0], [0, DOOR.y1, 0.04], 0.005, { all: t.dark, back: t.door, front: t.door }, { cell: 0.2, gloss: 0.25 });
  for (const z of [-0.004, 0.044]) {
    const d = z < 0 ? -1 : 1;
    b.limb([-w + 0.06, 0.93, z], [-w + 0.06, 0.93, z + d * 0.035], 0.011, 0.011, t.metal, { tint: [1.3, 1.1, 0.6], gloss: 0.9 });
    ball(b, -w + 0.06, 0.93, z + d * 0.05, 0.027, 1, t.metal);
    b.limb([-w + 0.06, 0.93, z], [-w + 0.06, 0.93, z + d * 0.004], 0.032, 0.03, t.metal, { tint: [1.3, 1.1, 0.6], gloss: 0.9 }, 12);
  }
  return b;
}
/** 문은 방 안쪽으로 열린다 */
export const doorModel = (angle: number) => place(DOOR.x1, 0, Z + 0.01, -angle);

/** 바퀴 의자. 원점이 바닥 가운데 */
export function buildChair(t: RoomTiles): MeshBuilder {
  const b = new MeshBuilder();
  const pad = (s: number, v: number) => Math.pow(Math.max(0, Math.sin(s * Math.PI) * Math.sin(v * Math.PI)), 0.32);
  b.rbox([-0.2, 0.425, -0.2], [0.2, 0.445, 0.2], 0.008, t.chair, { tint: [0.4, 0.4, 0.4], gloss: 0.3 });
  b.sheet(10, 10, (s, v) => [-0.215 + s * 0.43, 0.44 + pad(s, v) * 0.045, -0.215 + v * 0.43], t.chair, { repeat: [2, 2] });
  b.sheet(10, 10, (s, v) => [-0.17 + s * 0.34, 0.92 - v * 0.32, 0.21 + pad(s, v) * 0.03], t.chair, { repeat: [1.6, 1.6] });
  b.sheet(10, 10, (s, v) => [0.17 - s * 0.34, 0.92 - v * 0.32, 0.21 - pad(s, v) * 0.035], t.chair, { repeat: [1.6, 1.6] });
  b.cord([[0, 0.43, 0.1], [0, 0.43, 0.23], [0, 0.52, 0.255], [0, 0.72, 0.245]], 0.014, t.metal, { gloss: 0.6 });
  b.limb([0, 0.43, 0], [0, 0.1, 0], 0.022, 0.026, t.metal, { gloss: 0.7 }, 10);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const [x, z] = [Math.cos(a), Math.sin(a)];
    b.limb([0, 0.115, 0], [x * 0.24, 0.062, z * 0.24], 0.02, 0.012, t.chair, { tint: [0.5, 0.5, 0.5], gloss: 0.4 });
    b.limb([x * 0.24 - z * 0.014, 0.027, z * 0.24 + x * 0.014], [x * 0.24 + z * 0.014, 0.027, z * 0.24 - x * 0.014], 0.026, 0.026, t.chair, { tint: [0.35, 0.35, 0.35], gloss: 0.4 }, 9);
  }
  return b;
}
export const CHAIR_OUT = place(0.36, 0, -0.98, -0.7);
export const CHAIR_IN = place(0, 0, -1.02, 0);

export function buildCurtain(t: RoomTiles, closed: boolean): MeshBuilder {
  const b = new MeshBuilder();
  const y0 = WIN.y0 - 0.14;
  const y1 = WIN.y1 + 0.09;
  b.limb([WIN.x0 - 0.16, y1 + 0.012, -Z + 0.105], [WIN.x1 + 0.16, y1 + 0.012, -Z + 0.105], 0.008, 0.008, t.metal, { gloss: 0.7 }, 8);
  for (const x of [WIN.x0 - 0.17, WIN.x1 + 0.17]) ball(b, x, y1 + 0.012, -Z + 0.105, 0.016, 1, t.metal);
  // 주름: 위는 촘촘하고 아래로 갈수록 벌어진다
  const part = (x0: number, x1: number, folds: number) => {
    const f = (s: number, v: number): V3 => [x0 + s * (x1 - x0) + Math.sin(v * 3 + s * 4) * 0.008, y1 - v * (y1 - y0), -Z + 0.105 + Math.sin(s * folds * Math.PI * 2) * (0.014 + v * 0.018)];
    // 닫으면 가로등 빛이 천을 뚫고 누렇게 비친다
    b.sheet(Math.round(folds * 8), 8, f, t.curtain, closed ? { repeat: [folds * 0.4, 1.4], glow: 0.55, tint: [2.5, 1.35, 0.55] } : { repeat: [folds * 0.4, 1.4] });
    b.sheet(Math.round(folds * 8), 8, (s, v) => f(1 - s, v), t.curtain, { repeat: [folds * 0.4, 1.4], tint: [0.6, 0.6, 0.66] });
  };
  if (closed) part(WIN.x0 - 0.13, WIN.x1 + 0.13, 11);
  else {
    part(WIN.x0 - 0.14, WIN.x0 + 0.08, 4);
    part(WIN.x1 - 0.08, WIN.x1 + 0.14, 4);
  }
  return b;
}

/** 창밖에 보이는 발 하나 (무릎 아래). 원점은 발뒤꿈치 바닥, 앞이 +x */
export function buildFoot(t: RoomTiles, dress: boolean): MeshBuilder {
  const b = new MeshBuilder();
  const shoe: V3 = dress ? [0.09, 0.075, 0.085] : [0.55, 0.55, 0.6];
  const leg: V3 = dress ? [0.13, 0.13, 0.17] : [0.2, 0.25, 0.38];
  const glow = 0.12;
  b.rbox([-0.06, 0, -0.045], [0.2, 0.016, 0.045], 0.005, t.cloth, { tint: [0.06, 0.05, 0.05], glow });
  b.sheet(8, 8, (s, v) => {
    const a = s * Math.PI;
    const k = v < 0.5 ? 0.042 + v * 0.03 : 0.057 + (v - 0.5) * 0.075;
    return [0.205 - v * 0.265, 0.014 + Math.sin(a) * k, Math.cos(a) * 0.044 * Math.sqrt(Math.min(1, v * 3 + 0.12))];
  }, t.cloth, { tint: shoe, glow, gloss: dress ? 1 : 0.1 });
  // 바지: 신발 위로 살짝 접히며 내려온다
  b.sheet(10, 10, (s, v) => {
    const a = -s * Math.PI * 2;
    const y = 0.98 - v * 0.93;
    const r = 0.066 + Math.max(0, v - 0.86) * 0.12;
    return [0.005 + Math.cos(a) * r * 1.08 + (v > 0.86 ? (v - 0.86) * 0.16 : 0), y + Math.sin(a * 2 + v * 20) * 0.004, Math.sin(a) * r * 0.86];
  }, t.cloth, { tint: leg, glow, repeat: [2, 5] });
  return b;
}
/** 닫은 커튼에 비치는 그림자 (발 하나) */
export function buildFootShadow(t: RoomTiles): MeshBuilder {
  const z = -Z + 0.143;
  // 바짓단이 살짝 퍼지고, 그 아래 구두코가 둥글게 비친다
  const half = (v: number) => (v < 0.82 ? 0.062 + v * 0.008 : v < 0.88 ? 0.074 : 0.056 * Math.sqrt(Math.max(0, 1 - ((v - 0.88) / 0.12) ** 2)) + 0.004);
  return new MeshBuilder().sheet(4, 26, (s, v) => [(s - 0.5) * 2 * half(v) + Math.sin(v * 9) * 0.003, WIN.y1 + 0.075 - v * (WIN.y1 - WIN.y0 + 0.07), z], t.curtain, { tint: [0.3, 0.2, 0.2], glow: 1 });
}

/** 천장에 붙인 야광별: x, z, 크기, 돌아간 각도. 누우면 보이는 쪽이다. 여덟째는 셋째 밤부터 */
const STARS = [
  [-0.62, -0.95, 0.1, 0.3], [-0.2, -1.45, 0.075, 1.1], [0.08, -0.82, 0.12, 0.1], [0.42, -1.2, 0.08, 0.7], [0.66, -1.72, 0.1, 0.5], [0.95, -0.95, 0.075, 0.2], [-0.42, -1.75, 0.085, 0.9],
  [1.12, -1.5, 0.1, 0.45],
] as const;
export function buildStars(t: RoomTiles, count: number, dark: boolean): MeshBuilder {
  const b = new MeshBuilder();
  for (const [x, z, size, turn] of STARS.slice(0, count)) {
    const p = (dx: number, dz: number): V3 => [x + (dx * Math.cos(turn) - dz * Math.sin(turn)) * size, H - 0.006, z + (dx * Math.sin(turn) + dz * Math.cos(turn)) * size];
    b.quad(p(-0.5, 0.5), p(0.5, 0.5), p(0.5, -0.5), p(-0.5, -0.5), t.star, dark ? { cell: 9, glow: 1, tint: [0.42, 0.72, 0.34] } : { cell: 9, tint: [1.02, 1.08, 0.86] });
  }
  return b;
}

/** 창유리에 서린 김. 문틀 바로 뒤, 쇠창살 앞 */
export const buildFog = (t: RoomTiles) =>
  new MeshBuilder().quad([WIN.x0, WIN.y1, -Z - 0.13], [WIN.x1, WIN.y1, -Z - 0.13], [WIN.x1, WIN.y0, -Z - 0.13], [WIN.x0, WIN.y0, -Z - 0.13], t.fog, { glow: 0.5, tint: [0.72, 0.7, 0.68] });

/** 창밖에 내리는 눈송이 하나 */
export const buildFlake = (t: RoomTiles) => new MeshBuilder().quad([-0.007, 0.007, 0], [0.007, 0.007, 0], [0.007, -0.007, 0], [-0.007, -0.007, 0], t.light, { glow: 1, tint: [0.8, 0.7, 0.62] });
/** t초일 때 n번째 눈송이 자리. 창 바로 밖에서 천천히 비껴 내린다 */
export function flakeAt(n: number, t: number): V3 {
  const r = (k: number) => (((n * 7919 + k * 104729) % 997) / 997);
  const fall = 0.16 + r(1) * 0.12;
  const h = WIN.y1 - WIN.y0 + 0.5;
  const y = WIN.y1 + 0.25 - ((t * fall + r(2) * h) % h);
  return [WIN.x0 - 0.3 + r(3) * 1.6 + Math.sin(t * 0.7 + n) * 0.05, y, -2.3 - r(4) * 0.9];
}
export const FLAKES = 44;

export function buildRamen(t: RoomTiles, open: boolean): MeshBuilder {
  const b = new MeshBuilder();
  b.cylinder(0.78, 0.25, 0.2, 0.044, 0.06, 0.1, t.ramen, open ? t.broth : t.linen, { cell: 9 }, 18);
  if (open) b.at(place(0.78, 0.35, 0.2, 0), () => {
    b.limb([-0.05, 0.006, 0.02], [0.13, 0.03, -0.03], 0.003, 0.0045, t.linen, { tint: [0.95, 0.78, 0.5] }, 4);
    b.limb([-0.05, 0.006, 0.035], [0.13, 0.03, -0.01], 0.003, 0.0045, t.linen, { tint: [0.95, 0.78, 0.5] }, 4);
  });
  else for (const z of [0.192, 0.208]) b.limb([0.69, 0.355, z], [0.88, 0.355, z + 0.004], 0.003, 0.0045, t.linen, { tint: [0.95, 0.78, 0.5] }, 4);
  return b;
}

/** 벽에 붙인 쪽지. 단서 수만큼, 붙인 순서대로 자리가 정해져 있다 */
export const SLIP_MAX = 40;
export function buildSlips(t: RoomTiles, count: number): MeshBuilder {
  const b = new MeshBuilder();
  for (let i = 0; i < Math.min(SLIP_MAX, count); i++) {
    const z = 1.12 - (i % 8) * 0.23 + ((i * 37) % 7) * 0.008;
    const y = 1.72 - Math.floor(i / 8) * 0.19 - ((i * 53) % 5) * 0.012;
    const k = (((i * 29) % 9) - 4) * 0.03;
    const lift = 0.012 + ((i * 17) % 5) * 0.006;
    b.sheet(3, 4, (s, v) => [-X + 0.005 + lift * v * v, y - v * 0.15 + (s - 0.5) * k * 0.15, z - s * 0.15 - (v - 0.5) * k * 0.15], t.slip, { tint: i % 3 === 1 ? [0.9, 0.95, 1] : [1, 1, 0.95] });
  }
  return b;
}
