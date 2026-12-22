// 주인공의 반지하 방: 크기, 물건 자리, 만질 수 있는 것. 단위 m. 책상은 북쪽(-z) 벽, 방문은 등 뒤 남쪽 벽.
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
  | "computer" | "phone" | "memo" | "calendar" | "window" | "books" | "cassette" | "door" | "boiler" | "light" | "ramen" | "bed" | "wardrobe" | "slips" | "poster";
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
  spot("cassette", [1.48, 0.92, -0.75], [1.8, 1.2, -0.1]),
  spot("calendar", [1.72, 1.2, 0.55], [1.8, 1.72, 1.05]),
  spot("door", [DOOR.x0, 0, 1.9], [DOOR.x1, DOOR.y1, 2.1]),
  spot("boiler", [0.42, 1.12, 1.92], [0.64, 1.32, 2]),
  spot("light", [0.46, 1.38, 1.92], [0.6, 1.52, 2]),
  spot("ramen", [0.38, 0.22, 0.02], [0.92, 0.6, 0.42]),
  spot("bed", [-1.8, 0, -0.75], [-0.85, 0.3, 1.25]),
  spot("wardrobe", [-1.8, 0, 1.4], [-0.9, 1.7, 2]),
  spot("slips", [-1.8, 0.9, -0.7], [-1.74, 1.75, 1.2]),
];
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

// ---------------------------------------------------------------- 쌓기

const NOISE_CELL = 0.4;

/** 구멍 뚫린 북쪽·남쪽 벽 (구멍 둘레를 네 조각으로) */
function holedWall(b: MeshBuilder, z: number, facing: 1 | -1, hole: { x0: number; x1: number; y0: number; y1: number }, tile: Tile) {
  const piece = (x0: number, x1: number, y0: number, y1: number) => {
    if (x1 - x0 < 0.001 || y1 - y0 < 0.001) return;
    const [l, r] = facing === 1 ? [x0, x1] : [x1, x0];
    b.quad([l, y1, z], [r, y1, z], [r, y0, z], [l, y0, z], tile, { size: 0.8, cell: NOISE_CELL });
  };
  piece(-X, hole.x0, 0, H);
  piece(hole.x1, X, 0, H);
  piece(hole.x0, hole.x1, 0, hole.y0);
  piece(hole.x0, hole.x1, hole.y1, H);
}

export function buildShell(t: RoomTiles): MeshBuilder {
  const b = new MeshBuilder();
  const o = { size: 0.8, cell: NOISE_CELL };
  b.quad([-X, 0, -Z], [X, 0, -Z], [X, 0, Z], [-X, 0, Z], t.floor, { size: 1.1, cell: NOISE_CELL });
  b.quad([-X, H, Z], [X, H, Z], [X, H, -Z], [-X, H, -Z], t.ceiling, { size: 0.6, cell: NOISE_CELL });
  holedWall(b, -Z, 1, { x0: WIN.x0, x1: WIN.x1, y0: WIN.y0, y1: WIN.y1 }, t.wall);
  holedWall(b, Z, -1, { x0: DOOR.x0, x1: DOOR.x1, y0: 0, y1: DOOR.y1 }, t.wall);
  b.quad([X, H, -Z], [X, H, Z], [X, 0, Z], [X, 0, -Z], t.wall, o);
  b.quad([-X, H, Z], [-X, H, -Z], [-X, 0, -Z], [-X, 0, Z], t.wall, o);
  // 바깥벽 쪽 아래에 곰팡이
  b.quad([-X, 0.8, -Z + 0.004], [-0.95, 0.8, -Z + 0.004], [-0.95, 0, -Z + 0.004], [-X, 0, -Z + 0.004], t.mold, o);
  b.quad([0.68, 0.8, -Z + 0.004], [X, 0.8, -Z + 0.004], [X, 0, -Z + 0.004], [0.68, 0, -Z + 0.004], t.mold, o);
  b.quad([-X + 0.004, 0.8, -0.4], [-X + 0.004, 0.8, -Z], [-X + 0.004, 0, -Z], [-X + 0.004, 0, -0.4], t.mold, o);
  // 걸레받이
  for (const z of [-Z, Z - 0.02]) b.box([-X, 0, z], [z > 0 ? DOOR.x0 - 0.05 : X, 0.08, z + 0.02], t.dark, { size: 0.5 });
  b.box([X - 0.02, 0, -Z], [X, 0.08, Z], t.dark, { size: 0.5 });
  b.box([-X, 0, -Z], [-X + 0.02, 0.08, Z], t.dark, { size: 0.5 });
  // 창틀, 창턱, 쇠창살
  const w = WIN;
  b.box([w.x0 - 0.05, w.y0 - 0.05, -Z - 0.2], [w.x1 + 0.05, w.y0, -Z + 0.05], t.dark);
  b.box([w.x0 - 0.05, w.y1, -Z - 0.2], [w.x1 + 0.05, w.y1 + 0.05, -Z + 0.03], t.dark);
  b.box([w.x0 - 0.05, w.y0, -Z - 0.2], [w.x0, w.y1, -Z + 0.03], t.dark);
  b.box([w.x1, w.y0, -Z - 0.2], [w.x1 + 0.05, w.y1, -Z + 0.03], t.dark);
  b.box([(w.x0 + w.x1) / 2 - 0.015, w.y0, -Z - 0.08], [(w.x0 + w.x1) / 2 + 0.015, w.y1, -Z - 0.05], t.metal);
  for (let x = w.x0 + 0.1; x < w.x1; x += 0.16) b.box([x, w.y0, -Z - 0.19], [x + 0.016, w.y1, -Z - 0.175], t.metal, { tint: [0.35, 0.35, 0.4] });
  // 문틀
  b.box([DOOR.x0 - 0.05, 0, Z - 0.02], [DOOR.x0, DOOR.y1 + 0.05, Z + 0.1], t.dark);
  b.box([DOOR.x1, 0, Z - 0.02], [DOOR.x1 + 0.05, DOOR.y1 + 0.05, Z + 0.1], t.dark);
  b.box([DOOR.x0, DOOR.y1, Z - 0.02], [DOOR.x1, DOOR.y1 + 0.05, Z + 0.1], t.dark);
  // 바깥 골목: 땅, 담벼락 (가로등을 받아 스스로 빛나는 것처럼)
  b.quad([-2.5, GROUND_Y - 0.02, -3.6], [4.5, GROUND_Y - 0.02, -3.6], [4.5, GROUND_Y - 0.02, -Z - 0.2], [-2.5, GROUND_Y - 0.02, -Z - 0.2], t.snow, { size: 1, glow: 0.7, tint: [0.8, 0.62, 0.5] });
  b.quad([-2.5, 4.2, -3.6], [4.5, 4.2, -3.6], [4.5, GROUND_Y - 0.02, -3.6], [-2.5, GROUND_Y - 0.02, -3.6], t.alley, { size: 2.4, glow: 0.85, cell: 1 });
  // 문밖: 어두운 부엌 겸 현관. 신발장 위아래에 신발 두 켤레
  b.quad([0.3, 0, Z + 0.1], [1.8, 0, Z + 0.1], [1.8, 0, Z + 1.5], [0.3, 0, Z + 1.5], t.concrete, { size: 0.8 });
  b.quad([1.8, 2.1, Z + 1.5], [0.3, 2.1, Z + 1.5], [0.3, 0, Z + 1.5], [1.8, 0, Z + 1.5], t.wall, { size: 0.8, tint: [0.5, 0.5, 0.5] });
  b.quad([1.8, 2.1, Z + 0.1], [1.8, 2.1, Z + 1.5], [1.8, 0, Z + 1.5], [1.8, 0, Z + 0.1], t.wall, { size: 0.8, tint: [0.5, 0.5, 0.5] });
  b.quad([0.3, 2.1, Z + 1.5], [0.3, 2.1, Z + 0.1], [0.3, 0, Z + 0.1], [0.3, 0, Z + 1.5], t.wall, { size: 0.8, tint: [0.5, 0.5, 0.5] });
  b.box([0.85, 0, Z + 1.18], [1.55, 0.34, Z + 1.48], t.dark);
  for (const x of [0.98, 1.27]) shoePair(b, t, x, 0.34, Z + 1.33, x > 1.1 ? [0.45, 0.2, 0.22] : [0.75, 0.75, 0.8]);
  return b;
}

function shoePair(b: MeshBuilder, t: RoomTiles, x: number, y: number, z: number, tint: V3) {
  for (const dx of [0, 0.11]) {
    b.box([x + dx, y, z - 0.12], [x + dx + 0.085, y + 0.045, z + 0.12], t.cloth, { tint });
    b.box([x + dx, y + 0.045, z - 0.02], [x + dx + 0.085, y + 0.09, z + 0.12], t.cloth, { tint });
  }
}

export function buildFurniture(t: RoomTiles): MeshBuilder {
  const b = new MeshBuilder();
  // 책상
  b.box([-0.95, 0.69, -1.97], [0.68, 0.73, -1.34], t.desk, { size: 0.7, cell: 0.25 });
  for (const x of [-0.94, 0.62]) b.box([x, 0, -1.95], [x + 0.05, 0.69, -1.36], t.desk, { size: 0.7 });
  b.box([0.24, 0.42, -1.93], [0.62, 0.69, -1.36], t.desk, { size: 0.7 });
  b.box([0.38, 0.55, -1.362], [0.46, 0.57, -1.345], t.metal);
  // 누운 본체와 모니터
  b.box([-0.22, 0.73, -1.95], [0.22, 0.83, -1.5], { all: t.vents, front: t.pc, top: t.beige }, {});
  const { c, w, h } = SCREEN;
  const m = 0.03;
  const [x0, x1, y0, y1, zf] = [c[0] - w / 2 - m, c[0] + w / 2 + m, c[1] - h / 2 - m - 0.015, c[1] + h / 2 + m, c[2] + 0.012];
  // 화면 둘레 네 조각 (화면이 조금 들어가 있다)
  b.box([x0, y1 - m, c[2] - 0.05], [x1, y1, zf], t.beige);
  b.box([x0, y0, c[2] - 0.05], [x1, y0 + m + 0.015, zf], { all: t.beige, front: t.bezel });
  b.box([x0, y0 + m, c[2] - 0.05], [x0 + m, y1 - m, zf], t.beige);
  b.box([x1 - m, y0 + m, c[2] - 0.05], [x1, y1 - m, zf], t.beige);
  b.box([x0 + 0.02, y0 + 0.03, c[2] - 0.38], [x1 - 0.02, y1 - 0.01, c[2] - 0.05], { all: t.beige, left: t.vents, right: t.vents, top: t.vents });
  // 유리: 스스로 빛나는 통신 화면
  b.quad([c[0] - w / 2, c[1] + h / 2, c[2]], [c[0] + w / 2, c[1] + h / 2, c[2]], [c[0] + w / 2, c[1] - h / 2, c[2]], [c[0] - w / 2, c[1] - h / 2, c[2]], t.screen, { glow: 1, cell: 0.05 });
  // 자판, 마우스, 공책
  b.at(place(0, 0.73, -1.4, 0.03), () => b.box([-0.23, 0, -0.07], [0.23, 0.025, 0.07], { all: t.beige, top: t.keyboard }));
  b.at(place(0.33, 0.73, -1.42, -0.2), () => b.box([-0.03, 0, -0.05], [0.03, 0.028, 0.05], t.beige));
  b.at(place(0.5, 0.73, -1.62, 0.25), () => b.box([-0.1, 0, -0.13], [0.1, 0.018, 0.13], { all: t.cloth, top: t.slip }));
  // 전화기: 몸통과 수화기
  b.at(place(-0.77, 0.73, -1.56, 0.18), () => {
    b.box([-0.09, 0, -0.11], [0.09, 0.05, 0.11], { all: t.cloth, top: t.phone }, { tint: [1, 0.95, 0.9] });
    b.box([-0.11, 0.05, -0.1], [0.11, 0.085, -0.045], t.cloth, { tint: [0.62, 0.18, 0.16] });
  });
  // 전화선: 벽까지 늘어진다
  for (let i = 0; i < 6; i++) b.box([-0.92 + i * 0.12, 0.73, -1.9 + (i % 2) * 0.03], [-0.79 + i * 0.12, 0.738, -1.89 + (i % 2) * 0.03], t.cloth, { tint: [0.2, 0.2, 0.2] });
  // 책꽂이 두 칸과 카세트 라디오
  b.box([1.48, 0.88, -1.25], [1.8, 0.92, 0.35], t.desk, { size: 0.7 });
  b.box([1.5, 0.44, -1.25], [1.8, 0.47, 0.35], t.desk, { size: 0.7 });
  for (const z of [-1.25, -0.47, 0.31]) b.box([1.5, 0, z], [1.8, 0.88, z + 0.04], t.desk, { size: 0.7 });
  const row = (y: number, z0: number, z1: number, tint: V3) => b.quad([1.56, y + 0.36, z0], [1.56, y + 0.36, z1], [1.56, y, z1], [1.56, y, z0], t.books, { cell: 0.2, tint });
  row(0.47, -1.21, -0.47, [1, 1, 1]);
  row(0.47, -0.43, 0.31, [0.8, 0.85, 0.9]);
  row(0.02, -1.21, -0.47, [0.75, 0.7, 0.65]);
  b.box([1.56, 0.01, -0.35], [1.8, 0.3, 0.2], t.wardrobe, { tint: [0.6, 0.55, 0.5] });
  b.at(place(1.65, 0.92, -0.42, -Math.PI / 2), () => {
    b.box([-0.22, 0, -0.06], [0.22, 0.17, 0.06], { all: t.metal, front: t.radio }, { tint: [1, 1, 1] });
    b.box([-0.2, 0.17, -0.01], [0.2, 0.185, 0.01], t.metal);
  });
  // '쌤 곡' 테이프는 책상 위에 (act3 c_mod_familiar)
  b.at(place(-0.44, 0.73, -1.44, 0.3), () => b.box([-0.06, 0, -0.038], [0.06, 0.014, 0.038], { all: t.chair, top: t.cassette }));
  // 이부자리: 요, 베개, 헝클어진 담요
  b.box([-1.76, 0, -0.72], [-0.88, 0.09, 1.2], t.cloth, { size: 0.5, tint: [0.72, 0.7, 0.62] });
  b.box([-1.62, 0.09, -0.68], [-1.05, 0.18, -0.36], t.cloth, { size: 0.4, tint: [0.86, 0.82, 0.74] });
  b.at(place(-1.3, 0.09, 0.45, 0.09), () => {
    b.box([-0.48, 0, -0.55], [0.5, 0.1, 0.75], t.blanket, { size: 0.62, cell: 0.2 });
    b.box([-0.3, 0.1, -0.3], [0.38, 0.17, 0.35], t.blanket, { size: 0.62, cell: 0.2 });
  });
  // 비닐 옷장: 지붕이 조금 처졌다
  b.box([-1.78, 0, 1.44], [-0.92, 1.62, 1.98], t.wardrobe, { cell: 0.3 });
  b.box([-1.74, 1.62, 1.48], [-0.96, 1.66, 1.98], t.wardrobe);
  b.box([-1.6, 1.66, 1.55], [-1.15, 1.92, 1.95], t.desk, { tint: [1.25, 1.05, 0.8] });
  // 밥상과 커피포트
  b.box([0.38, 0.22, 0.02], [0.92, 0.25, 0.42], t.desk, { tint: [1.2, 0.8, 0.6] });
  for (const [x, z] of [[0.41, 0.05], [0.86, 0.05], [0.41, 0.36], [0.86, 0.36]] as const) b.box([x, 0, z], [x + 0.03, 0.22, z + 0.03], t.dark);
  b.cylinder(0.52, 0.25, 0.2, 0.07, 0.055, 0.17, t.metal, t.metal, { tint: [1.4, 1.4, 1.4] });
  b.box([0.575, 0.3, 0.19], [0.625, 0.39, 0.21], t.chair);
  // 벽에 붙은 것: 할 일, 포스터, 달력, 조절기, 스위치
  b.quad([-1.12, 1.5, -1.99], [-0.6, 1.52, -1.99], [-0.6, 1.09, -1.99], [-1.12, 1.07, -1.99], t.memo, { cell: 0.15 });
  b.quad([-1.78, 1.78, -1.99], [-1.21, 1.8, -1.99], [-1.2, 0.96, -1.99], [-1.77, 0.95, -1.99], t.poster, { cell: 0.2 });
  b.quad([1.79, 1.7, 0.56], [1.79, 1.7, 1.04], [1.79, 1.22, 1.04], [1.79, 1.22, 0.56], t.calendar, { cell: 0.12 });
  b.box([0.44, 1.14, 1.96], [0.62, 1.29, 2], { all: t.beige, back: t.boiler });
  b.box([0.48, 1.4, 1.97], [0.58, 1.5, 2], t.beige);
  b.box([0.51, 1.43, 1.955], [0.55, 1.47, 1.97], t.cloth);
  return b;
}

/** 천장 형광등. 켜짐은 따로 그린다 (빛남 면의 색을 못 바꾸니 메시를 두 벌) */
export function buildLamp(t: RoomTiles, on: boolean): MeshBuilder {
  const b = new MeshBuilder();
  b.box([-0.62, H - 0.07, -0.02], [0.62, H, 0.22], t.beige, { tint: [0.8, 0.8, 0.8] });
  for (const z of [0.03, 0.13]) b.box([-0.58, H - 0.11, z], [0.58, H - 0.07, z + 0.04], t.light, on ? { glow: 1, tint: [0.9, 1, 0.92] } : { tint: [0.35, 0.36, 0.38] });
  return b;
}
/** 경첩이 원점인 방문 (닫힌 상태에서 -x 쪽으로 뻗는다). 앞면이 방 안쪽(-z) */
export function buildDoor(t: RoomTiles): MeshBuilder {
  const w = DOOR.x1 - DOOR.x0;
  return new MeshBuilder().box([-w, 0.01, 0], [0, DOOR.y1, 0.04], { all: t.dark, back: t.door, front: t.door }, { cell: 0.3 });
}
/** 문은 방 안쪽으로 열린다 */
export const doorModel = (angle: number) => place(DOOR.x1, 0, Z + 0.01, -angle);

/** 바퀴 의자. 원점이 바닥 가운데 */
export function buildChair(t: RoomTiles): MeshBuilder {
  const b = new MeshBuilder();
  b.box([-0.21, 0.42, -0.2], [0.21, 0.48, 0.21], t.chair, { cell: 0.2 });
  b.box([-0.165, 0.6, 0.19], [0.165, 0.9, 0.22], t.chair, { cell: 0.2 });
  b.box([-0.02, 0.44, 0.2], [0.02, 0.6, 0.24], t.metal);
  b.box([-0.025, 0.08, -0.025], [0.025, 0.42, 0.025], t.metal);
  b.box([-0.22, 0.04, -0.02], [0.22, 0.08, 0.02], t.chair);
  b.box([-0.02, 0.04, -0.22], [0.02, 0.08, 0.22], t.chair);
  return b;
}
export const CHAIR_OUT = place(0.36, 0, -0.98, -0.7);
export const CHAIR_IN = place(0, 0, -1.02, 0);

export function buildCurtain(t: RoomTiles, closed: boolean): MeshBuilder {
  const b = new MeshBuilder();
  const y0 = WIN.y0 - 0.12;
  const y1 = WIN.y1 + 0.1;
  b.box([WIN.x0 - 0.12, y1, -Z + 0.02], [WIN.x1 + 0.12, y1 + 0.02, -Z + 0.07], t.metal);
  const part = (x0: number, x1: number) => b.quad([x0, y1, -Z + 0.055], [x1, y1, -Z + 0.055], [x1, y0, -Z + 0.055], [x0, y0, -Z + 0.055], t.curtain, { size: 0.5, cell: 0.2 });
  if (closed) part(WIN.x0 - 0.1, WIN.x1 + 0.1);
  else {
    part(WIN.x0 - 0.1, WIN.x0 + 0.06);
    part(WIN.x1 - 0.06, WIN.x1 + 0.1);
  }
  return b;
}

/** 창밖에 보이는 발 하나 (무릎 아래). 원점은 발뒤꿈치 바닥, 앞이 +x */
export function buildFoot(t: RoomTiles, dress: boolean): MeshBuilder {
  const b = new MeshBuilder();
  const shoe: V3 = dress ? [0.07, 0.06, 0.07] : [0.5, 0.5, 0.55];
  const leg: V3 = dress ? [0.1, 0.1, 0.13] : [0.16, 0.2, 0.3];
  b.box([-0.06, 0, -0.045], [0.2, 0.05, 0.045], t.cloth, { tint: shoe, glow: 0.2 });
  b.box([-0.06, 0.05, -0.045], [0.08, 0.09, 0.045], t.cloth, { tint: shoe, glow: 0.2 });
  b.box([-0.065, 0.08, -0.06], [0.075, 0.95, 0.06], t.cloth, { tint: leg, size: 0.3, glow: 0.2 });
  return b;
}
/** 닫은 커튼에 비치는 그림자 (발 하나) */
export function buildFootShadow(t: RoomTiles): MeshBuilder {
  const z = -Z + 0.058;
  return new MeshBuilder()
    .quad([-0.06, WIN.y1 + 0.08, z], [0.07, WIN.y1 + 0.08, z], [0.07, WIN.y0 + 0.04, z], [-0.06, WIN.y0 + 0.04, z], t.curtain, { tint: [0.4, 0.36, 0.36] })
    .quad([-0.06, WIN.y0 + 0.06, z + 0.001], [0.17, WIN.y0 + 0.06, z + 0.001], [0.17, WIN.y0, z + 0.001], [-0.06, WIN.y0, z + 0.001], t.curtain, { tint: [0.4, 0.36, 0.36] });
}

/** 창밖에 내리는 눈송이 하나 */
export const buildFlake = (t: RoomTiles) => new MeshBuilder().quad([-0.018, 0.018, 0], [0.018, 0.018, 0], [0.018, -0.018, 0], [-0.018, -0.018, 0], t.light, { glow: 1, tint: [0.8, 0.74, 0.72] });
/** t초일 때 n번째 눈송이 자리. 창 바로 밖에서 천천히 비껴 내린다 */
export function flakeAt(n: number, t: number): V3 {
  const r = (k: number) => (((n * 7919 + k * 104729) % 997) / 997);
  const fall = 0.16 + r(1) * 0.12;
  const h = WIN.y1 - WIN.y0 + 0.5;
  const y = WIN.y1 + 0.25 - ((t * fall + r(2) * h) % h);
  return [WIN.x0 - 0.3 + r(3) * 1.6 + Math.sin(t * 0.7 + n) * 0.05, y, -2.3 - r(4) * 0.9];
}
export const FLAKES = 22;

export function buildRamen(t: RoomTiles, open: boolean): MeshBuilder {
  const b = new MeshBuilder();
  b.cylinder(0.76, 0.25, 0.23, 0.045, 0.062, 0.1, t.ramen, open ? t.broth : t.cloth, { cell: 9 }, 10);
  if (!open) b.box([0.72, 0.351, 0.225], [0.8, 0.357, 0.235], t.dark); // 뚜껑에 올린 젓가락
  return b;
}

/** 벽에 붙인 쪽지. 단서 수만큼, 붙인 순서대로 자리가 정해져 있다 */
export const SLIP_MAX = 40;
export function buildSlips(t: RoomTiles, count: number): MeshBuilder {
  const b = new MeshBuilder();
  const x = -X + 0.012;
  for (let i = 0; i < Math.min(SLIP_MAX, count); i++) {
    const col = i % 8;
    const row = Math.floor(i / 8);
    const z = 1.12 - col * 0.23 + ((i * 37) % 7) * 0.008;
    const y = 1.72 - row * 0.19 - ((i * 53) % 5) * 0.012;
    const k = (((i * 29) % 9) - 4) * 0.004;
    b.quad([x, y + k, z], [x, y - k, z - 0.15], [x, y - 0.15 - k, z - 0.15], [x, y - 0.15 + k, z], t.slip, { tint: i % 3 === 1 ? [0.9, 0.95, 1] : [1, 1, 0.95] });
  }
  return b;
}
