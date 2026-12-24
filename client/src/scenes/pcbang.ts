// 신촌 사거리 PC방 (4막). 옛 호프집 자리라 벽 아래가 나무 판이다. 가운데 통로, 양쪽 벽을 보고 앉은 손님들.
// 걷기 장면과 정지 화면이 같은 방을 카메라만 바꿔 찍는다. 얼굴은 어디에도 만들지 않는다 (뒤통수뿐).
import { EMPTY_SEAT_TEXT } from "../text/pcbang";
import { apply, MeshBuilder, multiply, place, rng, rotationX, rotationY, rotationZ, translation, type Atlas, type Camera, type Light, type Mesh, type Tile, type V3 } from "../room3d/engine";
import { INK_NIGHT } from "../room3d/ink";
import { aged, fabric, plaster, plastic, wood } from "../room3d/materials";
import { grain, text } from "./paint";
import { buildBody, buildHead, hand, MEMBERS, neckAt, paintPerson, stranger, tube, loft, type Look, type Skin } from "./people";
import { ashtray, bag, cable, can, chair, crt, desk, extinguisher, fixture, fridge, keyboard, mouse, phone, ramen, rbox, trash, type PropTiles } from "./props";
import type { SceneDef, SceneFrame } from "./SceneCanvas";

const ROWS = [3, 5, 7, 9, 11, 13, 15] as const;
export const EMPTY_ROW = 15;
const CHAIR_X = 1.15;
const WALL = 2.3;
const FAR = 18.5;
const CEIL = 2.45;
/** 정전 때 다른 모니터들이 남기는 밝기 */
const DARK_GLOW = 0.05;
const HALF_PI = Math.PI / 2;

/** 빈자리 책상에 놓인 것과 그때 모니터에 쳐지는 말 (act4 ev_brought_seat). 정지 화면 id로 고른다 */
export interface SeatGift {
  item: "medicine" | "ticket";
  words: string;
}
export const SEAT_GIFTS: Readonly<Record<string, SeatGift>> = {
  chulgeun_seat_cold: { item: "medicine", words: "필히 챙겨 드시오." },
  chulgeun_seat_meal: { item: "ticket", words: "필히 챙겨 드시오." },
};

/** 0000의 노트북 화면: 닫힘 / 트래커 / 대화방 / 정전 뒤 */
export type LaptopView = "none" | "tracker" | "chat" | "midnight";
/** 노트북이 나오는 컷 → 노트북 화면 */
export const LAPTOP_SHOTS: Readonly<Record<string, LaptopView>> = { tracker_laptop: "tracker", laptop_lit: "chat", laptop_dark: "midnight" };

/** 장면을 바꾸는 값. 매 장 읽는다 */
export interface PcbangLive {
  camera(t: number): Camera;
  /** 23번 자리 고개 (0~1). 1이어도 뺨 옆까지만 */
  turn(t: number): number;
  /** 꺼진 형광등 수 0~4 */
  off(t: number): number;
  /** 책상 위 노트북 */
  laptop?: LaptopView;
  /** 빈자리 책상에 놓인 것 */
  gift?: SeatGift;
  /** 빈자리 모니터에 쳐진 글자 수 */
  typed(t: number): number;
  /** 문 닫은 뒤의 PC방 (watch/). 손님이 없고 형광등이 꺼져 있다. 자리마다 모니터를 따로 켜고 끈다 */
  closed?: Closed;
}
export interface Closed {
  /** 자리(-1:3)의 모니터가 켜진 정도 0~1. 꺼지는 중이면 그림이 줄어든다 */
  screen(seat: string): number;
  /** 서 있는 손님. 늘 등을 보인다 */
  guest(): { x: number; z: number; yaw: number } | null;
  /** 방이 어두워진 정도 0~1 */
  dim(): number;
}
/** 서 있는 손님: 천장에 닿을 듯 크고, 어깨는 좁고 처졌고, 목과 팔이 한 뼘쯤 길다 */
const GUEST: Look = { shoulder: 0.15, waist: 0.1, tall: 1.74, lean: 0, nod: 0.34, tilt: 0.24, hair: "ragged", coat: "#8d877a", pants: "#4a4742", hairColor: "#16120f", hands: "down" };
function buildGuest(b: MeshBuilder, t: Skin): void {
  for (const x of [-1, 1]) {
    tube(b, [x * 0.06, 0.8, 0], [x * 0.062, 0.42, 0.012], 0.055, 0.043, t.pants, {}, 14);
    tube(b, [x * 0.062, 0.42, 0.012], [x * 0.06, 0.05, 0.0], 0.043, 0.036, t.pants, {}, 14);
    rbox(b, [x * 0.06 - 0.036, 0, -0.17], [x * 0.06 + 0.036, 0.06, 0.055], 0.018, t.dark);
    // 소매는 손목 위에서 끝나고, 손은 무릎까지 내려온다
    const [sh, el, wr] = [[x * 0.15, 1.56, 0.0], [x * 0.2, 1.15, 0.035], [x * 0.185, 0.8, 0.0]] as const;
    tube(b, [x * 0.07, 1.635, 0.005], sh, 0.045, 0.047, t.coat, {}, 14);
    tube(b, sh, el, 0.046, 0.036, t.coat, {}, 14);
    tube(b, el, wr, 0.037, 0.034, t.coat, {}, 14);
    tube(b, wr, [x * 0.182, 0.7, -0.008], 0.019, 0.016, t.skin, {}, 10);
    hand(b, [x * 0.182, 0.7, -0.008], [x * 0.03, -1, -0.03], [0, 0, -1], [-x, 0, 0], [0.12, 0.05, 0.1, 0.2, 0.05], 1.1, t.skin);
  }
  loft(b, [[0.62, 0.165, 0.125, 0.01], [0.78, 0.15, 0.115, 0.008], [1.0, 0.122, 0.09, 0.004], [1.16, 0.112, 0.08, 0.004], [1.34, 0.135, 0.09, 0.014], [1.5, 0.15, 0.088, 0.016], [1.6, 0.118, 0.07, 0.006], [1.665, 0.062, 0.056, 0]], t.coat, {}, 26);
  // 긴 목. 등뼈 마디가 깃 위로 하나씩 드러난다
  const [, ny, nz] = neckAt(GUEST);
  loft(b, [[1.63, 0.042, 0.044, 0.0], [1.7, 0.034, 0.037, -0.004], [ny + 0.05, 0.034, 0.037, nz], [ny + 0.09, 0.036, 0.04, nz]], t.skin, {}, 16);
  for (let i = 0; i < 5; i++) loft(b, [[1.655 + i * 0.026, 0.002, 0.002, 0.034 - i * 0.003], [1.664 + i * 0.026, 0.009, 0.008, 0.036 - i * 0.003], [1.675 + i * 0.026, 0.002, 0.002, 0.034 - i * 0.003]], t.skin, {}, 8);
  loft(b, [[1.63, 0.064, 0.06, 0.002], [1.675, 0.054, 0.052, 0.002], [1.678, 0.046, 0.045, 0.002]], t.coat, {}, 18);
}

type Side = -1 | 1;
/** 자리 → 세상. 자리 안에서는 -z가 모니터 쪽 */
const seatAt = (side: Side, row: number) => place(side * CHAIR_X, 0, -row, side === 1 ? -HALF_PI : HALF_PI);

/** 자리 안에서 잡은 카메라(자리 좌표)를 세상으로. 자리마다 다른 거리·높이로 찍는다 */
function over(side: Side, row: number, eye: V3, look: V3, fov: number): Camera {
  const m = seatAt(side, row);
  const p = apply(m, eye);
  const q = apply(m, look);
  const [dx, dy, dz] = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  return { pos: p, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), fov };
}

const EMPTY_SEAT = over(1, EMPTY_ROW, [-0.55, 1.3, 1.0], [0.05, 0.86, -0.4], 0.85);
const GIFT_SEAT = over(1, EMPTY_ROW, [-0.42, 1.24, 0.5], [-0.06, 0.82, -0.52], 0.85);

/** 정지 화면 id → 카메라 (game/stills.ts). 여기 없는 그림은 예전 그림 파일을 쓴다 */
export const SHOTS: Readonly<Record<string, Camera>> = {
  pcbang_entrance: { pos: [0.35, 1.62, 1.1], yaw: 0.05, pitch: -0.07, fov: 1.0 },
  chulgeun_seat: EMPTY_SEAT,
  chulgeun_seat_cold: GIFT_SEAT,
  chulgeun_seat_meal: GIFT_SEAT,
  sysop_back: over(1, 13, [-0.5, 1.22, 0.85], [0.02, 0.95, -0.25], 0.78),
  britpop_back: over(1, 11, [0.62, 1.2, 0.72], [-0.02, 0.98, -0.12], 0.82),
  byeolsatang_back: over(-1, 13, [0.42, 1.12, 0.78], [-0.02, 0.92, -0.25], 0.76),
  dawn3am_back: over(-1, 11, [-0.42, 1.06, 0.95], [0.02, 1.0, -0.2], 0.8),
  eunhasu_hands: over(-1, 9, [0.5, 1.17, -0.02], [0.05, 0.84, -0.47], 0.8),
  seat_23_back: over(-1, EMPTY_ROW, [0.0, 1.16, 1.12], [0, 1.0, -0.3], 0.72),
  tracker_laptop: { pos: [0.98, 1.36, -13.62], yaw: -1.32, pitch: -0.42, fov: 0.72 },
  laptop_lit: { pos: [0.86, 1.42, -13.5], yaw: -1.2, pitch: -0.36, fov: 0.85 },
  laptop_dark: { pos: [0.35, 1.5, -13.3], yaw: -1.1, pitch: -0.24, fov: 0.95 },
  counter_desk: { pos: [0.1, 1.5, -15.4], yaw: 0.02, pitch: -0.1, fov: 0.95 },
  counter_phone: { pos: [0.95, 1.62, -16.35], yaw: 0.46, pitch: -0.52, fov: 0.75 },
};

/** 회원 자리. 나머지는 모르는 손님이다 (people.ts) */
const WHO: Readonly<Record<string, Look>> = {
  "1:13": MEMBERS.sysop, "1:11": MEMBERS.britpop, "-1:13": MEMBERS.byeolsatang, "-1:11": MEMBERS.dawn3am, "-1:9": MEMBERS.eunhasu, "-1:15": MEMBERS.seat23,
};

/**
 * 손님들이 게임에 맞춰 까딱이는 고개. 문 쪽에서는 저마다 다르고, 안으로 들어갈수록(deep 0→1) 한 박자가 된다.
 * 아무도 말하지 않는다.
 */
export function nod(t: number, row: number, side: number, deep: number): number {
  const k = Math.min(1, Math.max(0, deep));
  const own = (row * 2.4 + side) * (1 - k);
  return Math.sin(t * (0.7 + (row % 3) * 0.13 * (1 - k)) + own) * 0.07;
}

/** 통신 화면. on이 1보다 작으면 브라운관이 꺼지듯 가운데 줄로 줄어든다 */
const monitorPaint = (on: number) => (c: CanvasRenderingContext2D, w: number, h: number) => {
  c.fillStyle = "#07090b";
  c.fillRect(0, 0, w, h);
  if (on <= 0) return;
  const tall = Math.max(2, Math.round(h * on));
  const y0 = Math.floor((h - tall) / 2);
  c.fillStyle = on < 1 ? "#3a4cc4" : "#1a2ab8";
  c.fillRect(0, y0, w, tall);
  if (tall < 6) return;
  c.fillStyle = "#c8c8d0";
  c.fillRect(0, y0, w, Math.max(1, Math.round(5 * on)));
  for (let i = 0; i < 6; i++) c.fillRect(4, y0 + Math.round((11 + i * 6) * on), 14 + ((i * 23) % 38), Math.max(1, Math.round(2 * on)));
};

/** 문 닫은 PC방 한 장. 켜진 모니터가 유일한 불빛이고, 다 끄면 비상구 표시만 남는다 */
function closedFrame(live: PcbangLive, c: Closed, atlas: Atlas, t: Record<string, Tile>, room: SceneFrame["items"], mesh: (b: MeshBuilder) => Mesh, skin: Skin): (time: number) => SceneFrame {
  const b = new MeshBuilder();
  buildGuest(b, skin);
  const body = mesh(b);
  const head = mesh(buildHead(GUEST, skin));
  const lay = multiply(translation(...neckAt(GUEST)), multiply(rotationX(-GUEST.nod), rotationZ(GUEST.tilt)));
  const seats = ([-1, 1] as const).flatMap((side) => ROWS.map((row) => ({ k: `${side}:${row}`, side, row, shown: 0 })));
  return (time) => {
    const cam = live.camera(time);
    for (const s of seats) {
      const on = Math.round(c.screen(s.k) * 12) / 12;
      if (on === s.shown) continue;
      s.shown = on;
      atlas.repaint(t[`mon${s.k}`]!, monitorPaint(on));
    }
    const lit = 1 - c.dim() * 0.94;
    const lights: Light[] = seats
      .filter((s) => s.shown > 0)
      .sort((p, q) => Math.abs(p.row + cam.pos[2]) - Math.abs(q.row + cam.pos[2]))
      .slice(0, 4)
      .map((s) => ({ pos: [s.side * 1.45, 1.05, -s.row] as V3, color: [0.85 * lit * s.shown, 1.15 * lit * s.shown, 2.1 * lit * s.shown] as V3, radius: 2.5 }));
    lights.push({ pos: [-1.8, 1.95, -FAR + 0.6], color: [0.25, 1.3, 0.62], radius: 3 });
    const on = seats.reduce((n, s) => n + s.shown, 0);
    const a = (0.13 + 0.018 * on) * lit;
    const g = c.guest();
    const at = g && place(g.x, 0, g.z, g.yaw);
    return {
      scene: { camera: cam, lights, ambient: [a * 0.85, a, a * 1.3], fog: { color: [0.03, 0.037, 0.055], near: 4, far: 20 }, glow: [lit, lit, lit], ink: INK_NIGHT.n4!, time },
      items: at ? [...room, { mesh: body, model: at }, { mesh: head, model: multiply(at, lay) }] : room,
    };
  };
}

interface Model {
  big: MeshBuilder;
  detail: MeshBuilder;
  heads: { head: MeshBuilder; model: Float32Array; lay: Float32Array; side: Side; row: number }[];
}
/** 노트북 화면별로 지어 둔 방 (칸 번호는 prepaint 순서가 같아서 다시 써도 맞는다) */
const MODELS = new Map<string, Model>();
const fixtures = [-1, -4.5, -8, -11.5, -15];

export function pcbang(live: PcbangLive): SceneDef {
  const T: Record<string, Tile> = {};
  const people = new Map<string, { look: Look; skin: Skin }>();
  let guest: Skin | null = null;
  const words = live.gift?.words ?? EMPTY_SEAT_TEXT;
  const cut = words.lastIndexOf(" ", 7); // 첫 줄은 일곱 자까지, 낱말 사이에서 넘긴다
  const paintTerm = (n: number) => (c: CanvasRenderingContext2D, w: number, h: number) => {
    c.fillStyle = "#0000a8";
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#a8a8a8";
    c.fillRect(0, 0, w, 10);
    const s = [...words].slice(0, n).join("");
    text(c, s.slice(0, cut), 6, 34, "#ffffff", 16);
    text(c, s.slice(cut + 1), 6, 52, "#ffffff", 16);
    c.fillStyle = "#e0e0e0";
    const line2 = n > cut;
    c.font = '16px "NeoDunggeunmo", monospace';
    c.fillRect(8 + c.measureText(line2 ? s.slice(cut + 1) : s).width, line2 ? 52 : 34, 8, 15);
  };
  const makeModel = (): Model => {
      const t = T as Record<string, Tile>;
      const b = new MeshBuilder(); // 큰 면. 그림자를 굽는다
      const d = new MeshBuilder(); // 잔물건과 사람
      const Z0 = 2;
      b.quad([-WALL, 0, -FAR], [WALL, 0, -FAR], [WALL, 0, Z0], [-WALL, 0, Z0], t.floor!, { size: 1, cell: 0.7 });
      b.quad([-WALL, CEIL, Z0], [WALL, CEIL, Z0], [WALL, CEIL, -FAR], [-WALL, CEIL, -FAR], t.ceil!, { size: 1.2, cell: 0.8 });
      for (const [y0, y1, tile] of [[0, 1.0, t.wood!], [1.0, CEIL, t.wall!]] as const) {
        b.quad([-WALL, y1, Z0], [-WALL, y1, -FAR], [-WALL, y0, -FAR], [-WALL, y0, Z0], tile, { size: 1, cell: 0.8 });
        b.quad([WALL, y1, -FAR], [WALL, y1, Z0], [WALL, y0, Z0], [WALL, y0, -FAR], tile, { size: 1, cell: 0.8 });
        b.quad([-WALL, y1, -FAR], [WALL, y1, -FAR], [WALL, y0, -FAR], [-WALL, y0, -FAR], tile, { size: 1, cell: 0.8 });
      }
      b.quad([-WALL + 0.01, 2.2, -5.2], [-WALL + 0.01, 2.2, -6.8], [-WALL + 0.01, 1.66, -6.8], [-WALL + 0.01, 1.66, -5.2], t.ghost!);
      b.quad([WALL - 0.01, 2.1, -7.9], [WALL - 0.01, 2.1, -7.1], [WALL - 0.01, 1.86, -7.1], [WALL - 0.01, 1.86, -7.9], t.smoke!);
      const P: PropTiles = { plastic: t.beige!, dark: t.dark!, metal: t.metal!, wood: t.desk!, cloth: t.chair!, keys: t.keys!, red: t.red!, white: t.white!, led: t.led! };
      for (const z of fixtures) fixture(b, P, t.light!, z, CEIL);
      // 나무 판 위 띠, 걸레받이, 들보 (호프집 때부터 있던 것)
      for (const s of [-1, 1]) {
        b.box([s * (WALL - 0.02) - 0.02, 0.98, -FAR], [s * (WALL - 0.02) + 0.02, 1.03, Z0], t.wood!, { size: 1, cell: 1 });
        b.box([s * (WALL - 0.015) - 0.015, 0, -FAR], [s * (WALL - 0.015) + 0.015, 0.1, Z0], t.dark!, { size: 1, cell: 1 });
        // 천장 모서리 배관과 전선
        tube(b, [s * (WALL - 0.12), CEIL - 0.1, Z0], [s * (WALL - 0.12), CEIL - 0.1, -FAR], 0.035, 0.035, t.metal!, {}, 7);
        for (let z = 0; z > -FAR; z -= 3) cable(b, [s * (WALL - 0.05), CEIL - 0.2, z], [s * (WALL - 0.05), CEIL - 0.2, z - 3], 0.09, t.dark!, 0.01);
      }
      for (const z of [-2.75, -6.25, -9.75, -13.25]) b.box([-WALL, CEIL - 0.16, z - 0.07], [WALL, CEIL, z + 0.07], t.wood!, { size: 1, cell: 0.8 });
      // 벽시계, 소화기, 쓰레기통
      b.quad([WALL - 0.03, 2.12, -5.18], [WALL - 0.03, 2.12, -4.82], [WALL - 0.03, 1.76, -4.82], [WALL - 0.03, 1.76, -5.18], t.clock!);
      extinguisher(d, P, -WALL + 0.12, -0.6);
      trash(d, P, WALL - 0.2, -1.2);
      trash(d, P, -WALL + 0.2, -16.3);
      // 카운터: 컵라면 선반, 냉장고, 요금표, 돈통, 전화
      rbox(b, [-1.55, 1.0, -17.36], [1.35, 1.05, -16.82], 0.012, t.desk!, { size: 0.8, cell: 0.8 });
      b.box([-1.5, 0, -17.3], [1.3, 1.0, -16.9], { front: t.wood!, all: t.desk! }, { size: 1 });
      b.quad([-1.7, 2.2, -FAR + 0.01], [0.3, 2.2, -FAR + 0.01], [0.3, 1.15, -FAR + 0.01], [-1.7, 1.15, -FAR + 0.01], t.shelf!, { glow: 0.25 });
      for (const y of [1.13, 1.49, 1.84]) b.box([-1.75, y, -FAR], [0.35, y + 0.025, -FAR + 0.2], t.wood!, { size: 0.8 });
      for (let i = 0; i < 9; i++) ramen(d, P, -1.6 + i * 0.22, -FAR + 0.1, i % 2 ? 1.155 : 1.515);
      b.quad([0.5, 2.25, -FAR + 0.01], [1.35, 2.25, -FAR + 0.01], [1.35, 1.83, -FAR + 0.01], [0.5, 1.83, -FAR + 0.01], t.price!, { glow: 0.15 });
      fridge(d, P, t.light!, [t.can0!, t.can1!, t.can2!, t.can3!, t.can4!], 1.58, -FAR + 0.02);
      b.box([-2.2, 2.05, -FAR + 0.02], [-1.75, 2.28, -FAR + 0.08], { front: t.exit!, all: t.dark! }, { glow: 0.8 });
      phone(d, P, 0.56, 1.05, -17.1);
      rbox(b, [-0.62, 1.05, -17.28], [-0.22, 1.13, -16.95], 0.01, t.beige!); // 돈통
      ashtray(d, P, -0.05, -17.05, 1.05);
      can(d, P, 0.05, -17.18, 1.05);

      const heads: { head: MeshBuilder; model: Float32Array; lay: Float32Array; side: Side; row: number }[] = [];
      const games = [t.game0!, t.game1!, t.game0!, t.game2!, t.game1!];
      const g = rng(65);
      for (const side of [-1, 1] as const)
        for (const row of ROWS) {
          const k = `${side}:${row}`;
          const empty = side === 1 && row === EMPTY_ROW;
          const seat23 = side === -1 && row === EMPTY_ROW;
          const member = WHO[k] !== undefined;
          b.at(seatAt(side, row), () => d.at(seatAt(side, row), () => {
            const n = row * 2 + (side + 1) / 2;
            desk(b, P, n);
            rbox(b, [0.94, 0.02, -1.14], [0.975, 1.24, -0.3], 0.008, t.part!, { size: 0.8 });
            rbox(b, [0.93, 1.235, -1.15], [0.985, 1.26, -0.29], 0.008, t.metal!);
            const tile = live.closed ? t[`mon${k}`]! : empty ? t.term! : seat23 ? t.off! : member ? t.game2! : games[Math.floor(g() * games.length)]!;
            crt(d, P, tile, seat23 && !live.closed ? 0 : 1, n);
            keyboard(d, P);
            mouse(d, { ...P, cloth: t.mat! });
            chair(d, P);
            if (g() < 0.6) ashtray(d, P, 0.62, -0.62);
            if (g() < 0.5) can(d, P, 0.68, -0.85);
            if (!member && g() < 0.5) bag(d, P, 0.58, -0.62, t.bagA!);
            if (live.closed) {
              // 다들 집에 갔다
            } else if (empty) {
              // 의자에 걸린 양복 윗도리. 어깨는 아직 사람 모양이고 소매는 바닥 쪽으로 늘어져 있다
              loft(b, [[0.3, 0.2, 0.035, 0.235], [0.5, 0.205, 0.04, 0.235], [0.7, 0.215, 0.045, 0.225], [0.765, 0.19, 0.045, 0.215], [0.79, 0.06, 0.035, 0.21]], t.jacket!, {}, 12);
              for (const x of [-1, 1]) {
                tube(b, [x * 0.195, 0.745, 0.22], [x * 0.235, 0.5, 0.235], 0.045, 0.038, t.jacket!, {}, 7);
                tube(b, [x * 0.235, 0.5, 0.235], [x * 0.225, 0.26, 0.225], 0.038, 0.034, t.jacket!, {}, 7);
              }
              if (live.gift) {
                const [w, h, tile] = live.gift.item === "medicine" ? [0.17, 0.23, t.medicine!] : [0.15, 0.08, t.ticket!];
                const [x0, z0] = [-0.45, -0.42 - h]; // 자판 왼쪽, 책상 앞 끝
                b.box([x0, 0.73, z0], [x0 + w, 0.742, z0 + h], t.white!);
                b.quad([x0, 0.744, z0], [x0 + w, 0.744, z0], [x0 + w, 0.744, z0 + h], [x0, 0.744, z0 + h], tile, { cell: 1 });
              }
            } else {
              const p = people.get(k)!;
              buildBody(d, p.look, p.skin);
            }
            if (g() < 0.4) ramen(d, P, empty ? -0.62 : -0.4, -0.6);
            if (k === "1:13" && live.laptop) {
              // 가방에서 꺼낸 노트북. 정전 때는 이 화면만 남으므로 어두워진 만큼 되돌려 밝힌다
              const up = live.laptop === "midnight" ? 1 / DARK_GLOW : 1;
              b.box([-0.82, 0.73, -0.86], [-0.42, 0.755, -0.56], { top: t.keys!, all: t.dark! });
              b.box([-0.82, 0.755, -0.89], [-0.42, 1.03, -0.865], t.dark!);
              b.quad([-0.8, 1.015, -0.852], [-0.44, 1.015, -0.852], [-0.44, 0.775, -0.852], [-0.8, 0.775, -0.852], t.lap!, { glow: 1, cell: 1, tint: [up, up, up] });
            }
            if (k === "-1:9") b.box([-0.46, 0.73, -0.62], [-0.32, 0.75, -0.44], t.white!); // 작은 수첩
            if (k === "-1:13") b.box([-0.6, 0.73, -0.7], [-0.3, 0.78, -0.46], t.red!); // 앨범
            if (k === "-1:11") b.box([0.35, 0.73, -0.75], [0.55, 0.85, -0.55], t.part!); // 디스켓 통
          }));
          if (!empty && !live.closed) {
            const p = people.get(k)!;
            const lay = multiply(rotationX(-p.look.nod), rotationZ(p.look.tilt));
            heads.push({ head: buildHead(p.look, p.skin), model: multiply(seatAt(side, row), translation(...neckAt(p.look))), lay, side, row });
          }
        }
      return { big: b, detail: d, heads };
  };
  return {
    prepaint(a: Atlas) {
      // 손때 묻은 리놀륨, 담배 연기에 누레진 천장 석고판과 벽, 호프집 때부터 붙어 있던 나무 판
      T.floor = a.add(256, 256, aged((c, w, h) => {
        plaster([92, 87, 76], 41, 0.4)(c, w, h);
        c.fillStyle = "rgba(24,20,16,.5)";
        for (const k of [0, 128]) {
          c.fillRect(0, k, w, 2);
          c.fillRect(k, 0, 2, h);
        }
        c.fillStyle = "rgba(255,250,230,.05)";
        c.fillRect(2, 2, 125, 125);
        c.fillRect(130, 130, 125, 125);
      }, 3, 1));
      T.ceil = a.add(256, 256, aged((c, w, h) => {
        plaster([128, 124, 108], 42, 0.5)(c, w, h);
        c.fillStyle = "rgba(30,26,20,.55)";
        for (const k of [0, 128]) {
          c.fillRect(0, k, w, 2);
          c.fillRect(k, 0, 2, h);
        }
        const r0 = rng(421);
        c.fillStyle = "rgba(40,34,26,.35)";
        for (let i = 0; i < 900; i++) c.fillRect(Math.floor(r0() * w), Math.floor(r0() * h), 1 + Math.floor(r0() * 2), 1);
      }, 5, 1));
      T.wall = a.add(256, 256, aged(plaster([140, 134, 108], 43, 0.8), 9, 1));
      T.wood = a.add(256, 256, aged(wood([88, 58, 34], 44, 4), 6, 0.7));
      T.desk = a.add(256, 256, aged(wood([132, 106, 74], 46), 8, 0.8));
      T.beige = a.add(128, 128, aged(plastic([186, 176, 148], 47, 0.8), 4, 0.6));
      T.dark = a.add(16, 16, grain("#17171a", 0.3, 48));
      T.chair = a.add(128, 128, fabric([44, 50, 66], 49, 0.8));
      T.light = a.add(16, 16, grain(live.closed ? "#1c2420" : "#f4fff6", 0.02, 50));
      T.part = a.add(128, 128, fabric([82, 90, 110], 51, 1));
      T.keys = a.add(48, 16, (c, w, h) => {
        grain("#958d78", 0.06, 52)(c, w, h);
        for (let y = 2; y < h - 2; y += 3) for (let x = 2; x < w - 2; x += 3) {
          c.fillStyle = "#cdc6b0";
          c.fillRect(x, y, 2, 2);
        }
      });
      const r = rng(53);
      // 내려다보는 전략 게임, 우주 비행 게임, 통신 화면
      T.game0 = a.add(64, 48, (c, w, h) => {
        grain("#3f6034", 0.25, 54)(c, w, h);
        for (let i = 0; i < 26; i++) {
          c.fillStyle = r() < 0.5 ? "#c9b25a" : "#8a4438";
          c.fillRect(Math.floor(r() * 58), Math.floor(r() * 34), 3, 3);
        }
        c.fillStyle = "#25282e";
        c.fillRect(0, 37, w, 11);
        c.fillStyle = "#59c25a";
        c.fillRect(2, 39, 9, 7);
      });
      T.game1 = a.add(64, 48, (c, w, h) => {
        c.fillStyle = "#05050c";
        c.fillRect(0, 0, w, h);
        for (let i = 0; i < 40; i++) {
          c.fillStyle = "#c8c8e0";
          c.fillRect(Math.floor(r() * w), Math.floor(r() * h), 1, 1);
        }
        c.fillStyle = "#e06a3a";
        c.fillRect(27, 20, 9, 6);
        c.fillStyle = "#8cd0ff";
        c.fillRect(30, 36, 4, 8);
      });
      T.game2 = a.add(64, 48, (c, w, h) => {
        c.fillStyle = "#0000a8";
        c.fillRect(0, 0, w, h);
        c.fillStyle = "#a8a8a8";
        c.fillRect(0, 0, w, 5);
        for (let y = 9; y < 44; y += 5) {
          c.fillStyle = r() < 0.3 ? "#ffff55" : "#d0d0d0";
          c.fillRect(3, y, 10 + Math.floor(r() * 44), 2);
        }
      });
      T.off = a.add(16, 16, grain("#0b0f12", 0.4, 55));
      T.term = a.add(128, 96, paintTerm(0));
      T.shelf = a.add(96, 64, (c, w, h) => {
        grain("#3a3128", 0.15, 56)(c, w, h);
        for (let s = 0; s < 3; s++) {
          c.fillStyle = "#8a7a5c";
          c.fillRect(0, 19 + s * 21, w, 2);
          for (let x = 3; x < w - 9; x += 9) {
            c.fillStyle = ["#c33a2c", "#e8dcc0", "#d99a2c", "#3a7a4c"][Math.floor(r() * 4)]!;
            c.fillRect(x, 8 + s * 21, 7, 11);
            c.fillStyle = "#f4efe0";
            c.fillRect(x, 8 + s * 21, 7, 2);
          }
        }
      });
      T.price = a.add(96, 48, (c, w, h) => {
        grain("#e2dcc6", 0.06, 57)(c, w, h);
        text(c, "1시간 1000", 4, 4, "#8a1c1c", 16);
        text(c, "컵라면 800", 4, 26, "#202020", 16);
      });
      T.smoke = a.add(80, 24, (c, w, h) => {
        grain("#d8d2bf", 0.06, 58)(c, w, h);
        text(c, "흡연석", w / 2, 4, "#303030", 16, "center");
      });
      T.exit = a.add(48, 24, (c, w, h) => {
        grain("#1f7a44", 0.05, 59)(c, w, h);
        text(c, "비상구", 0, 4, "#f0fff0", 16);
      });
      // 벽에 남은 옛 간판 자국
      T.ghost = a.add(96, 32, (c, w, h) => {
        grain("#847e6a", 0.1, 60)(c, w, h);
        text(c, "호프", 32, 0, "#77715d", 32);
      });
      T.lap = a.add(96, 64, (c, w, h) => {
        const v = live.laptop ?? "none";
        c.fillStyle = v === "tracker" ? "#1c1c24" : v === "none" ? "#0b0d10" : "#0000a8";
        c.fillRect(0, 0, w, h);
        if (v === "tracker") {
          // 네 줄로 흘러가는 음표 칸
          for (let row = 0; row < 12; row++)
            for (let ch = 0; ch < 4; ch++) {
              c.fillStyle = row === 6 ? "#ffff55" : r() < 0.55 ? "#55c8a0" : "#40505a";
              c.fillRect(4 + ch * 23, 5 + row * 5, 6 + Math.floor(r() * 3) * 4, 2);
            }
        } else if (v === "chat") {
          c.fillStyle = "#a8a8a8";
          c.fillRect(0, 0, w, 6);
          c.fillStyle = "#d8d8d8";
          for (let y = 11; y < 56; y += 6) c.fillRect(4, y, 16 + Math.floor(r() * 66), 2);
        } else if (v === "midnight") text(c, "02:22", w / 2, 22, "#ffffff", 32, "center");
      });
      T.metal = a.add(16, 16, grain("#8c8f92", 0.12, 70));
      T.led = a.add(8, 8, grain("#6dff8a", 0.02, 71));
      T.mat = a.add(16, 16, grain("#2a3a5c", 0.15, 72));
      T.bagA = a.add(16, 16, grain("#5a3a2a", 0.2, 73));
      ["#c23a2c", "#2f6ab0", "#e0b83a", "#3f8a50", "#e6e0d0"].forEach((c, i) => (T[`can${i}`] = a.add(8, 16, grain(c, 0.08, 74 + i))));
      T.clock = a.add(48, 48, (c, w, h) => {
        c.fillStyle = "#e8e2cc";
        c.fillRect(0, 0, w, h);
        c.fillStyle = "#202020";
        for (let i = 0; i < 12; i++) c.fillRect(23 + Math.round(Math.sin((i / 6) * Math.PI) * 19), 23 - Math.round(Math.cos((i / 6) * Math.PI) * 19), 2, 2);
        c.fillRect(23, 10, 2, 14); // 분침
        c.fillRect(12, 23, 12, 2); // 시침: 아홉 시
      });
      T.jacket = a.add(32, 32, (c, w, h) => {
        grain("#30343f", 0.12, 61)(c, w, h);
        c.fillStyle = "#23262f";
        c.fillRect(15, 6, 2, 26);
        c.fillRect(4, 0, 24, 3);
      });
      // 약국 봉투와 식권. 글씨는 볼펜이다
      T.medicine = a.add(96, 128, (c, w, h) => {
        grain("#e9e5d8", 0.05, 81)(c, w, h);
        c.fillStyle = "#2f7a4c";
        c.fillRect(0, 0, w, 24);
        text(c, "약", w / 2, 4, "#f2f4ea", 16, "center");
        text(c, "감기", 14, 46, "#26345e", 32);
        text(c, "식후", 14, 84, "#26345e", 32);
      });
      T.ticket = a.add(96, 48, (c, w, h) => {
        grain("#d9c78e", 0.08, 82)(c, w, h);
        c.fillStyle = "#8a4a30";
        c.fillRect(3, 3, w - 6, 1);
        c.fillRect(3, h - 4, w - 6, 1);
        text(c, "식권", w / 2, 7, "#5a2c1c", 16, "center");
        text(c, "12.31", w / 2, 25, "#26345e", 16, "center");
      });
      T.white = a.add(16, 16, grain("#e6e0cf", 0.05, 63));
      T.red = a.add(16, 16, grain("#a83226", 0.1, 64));
      if (live.closed) {
        for (const side of [-1, 1] as const) for (const row of ROWS) T[`mon${side}:${row}`] = a.add(64, 48, monitorPaint(0));
        guest = paintPerson(a, GUEST, 91);
        return;
      }
      for (const side of [-1, 1] as const)
        for (const row of ROWS) {
          const k = `${side}:${row}`;
          const look = WHO[k] ?? stranger(row * 2 + (side + 1) / 2);
          people.set(k, { look, skin: paintPerson(a, look, row * 5 + side) });
        }
    },
    build(mesh, atlas, shade) {
      const t = T as Record<string, Tile>;
      // 방은 한 번만 짓고 굽는다. 컷이 바뀔 때마다 다시 만들지 않는다
      const key = `${live.laptop ?? "none"}:${live.gift?.item ?? ""}${live.closed ? ":closed" : ""}`;
      const model = MODELS.get(key) ?? makeModel();
      MODELS.set(key, model);
      const world = mesh(model.big);
      const detail = mesh(model.detail);
      // 구석 그늘만 굽는다. 형광등은 카메라에 가까운 것부터 골라 켜므로 빛가림은 굽지 않는다
      shade?.([{ mesh: world, from: model.big }], [], { lights: [], reach: 0.55, aoRays: 12, strength: 0.7 });
      const heads = model.heads.map((h) => ({ ...h, mesh: mesh(h.head) }));
      if (live.closed) return closedFrame(live, live.closed, atlas, t, [{ mesh: world }, { mesh: detail }], mesh, guest!);
      let typed = 0;
      return (time) => {
        const n = Math.min([...words].length, live.typed(time));
        if (n !== typed) {
          typed = n;
          atlas.repaint(t.term!, paintTerm(n));
        }
        const cam = live.camera(time);
        const off = live.off(time);
        // 가까운 형광등 넷. 문 쪽부터 하나씩 꺼진다
        const near = fixtures
          .map((z, i) => ({ z, on: i >= off }))
          .sort((p, q) => Math.abs(p.z - cam.pos[2] + 1.5) - Math.abs(q.z - cam.pos[2] + 1.5))
          .slice(0, 4);
        const lights: Light[] = near.filter((f) => f.on).map((f) => ({ pos: [0, CEIL - 0.25, f.z] as V3, color: [1.15, 1.32, 1.12] as V3, radius: 3 }));
        // 모니터들이 비추는 푸른 빛
        lights.push({ pos: [0, 0.95, cam.pos[2] - 1.2], color: [0.14, 0.22, 0.5], radius: 2.4 });
        if (off >= fixtures.length) lights.length = 0;
        // 노트북 앞자리: 자리 안 좌표 (-0.62, 1, -0.6)를 세상으로
        if (live.laptop && live.laptop !== "none") lights.unshift({ pos: [CHAIR_X + 0.55, 1.0, -13.62], color: [0.16, 0.24, 0.8], radius: 0.75 });
        const turn = Math.min(1, Math.max(0, live.turn(time)));
        return {
          scene: {
            camera: cam,
            lights,
            ambient: off >= fixtures.length ? [0.05, 0.06, 0.1] : [0.27, 0.28, 0.3],
            fog: { color: [0.13, 0.14, 0.14], near: 3.5, far: 22 },
            glow: off >= fixtures.length ? [DARK_GLOW, DARK_GLOW, DARK_GLOW] : [1, 1, 1],
            ink: INK_NIGHT.n5! + (off / fixtures.length) * 0.2,
            time,
          },
          items: [
            { mesh: world },
            { mesh: detail },
            // 손님들 머리는 게임에 맞춰 조금씩 움직인다. 23번은 움직이지 않는다
            ...heads.map((h) => ({
              mesh: h.mesh,
              model: multiply(multiply(h.model, rotationY(h.side === -1 && h.row === EMPTY_ROW ? -turn * 1.45 : nod(time, h.row, h.side, -cam.pos[2] / EMPTY_ROW))), h.lay),
            })),
          ],
        };
      };
    },
  };
}
