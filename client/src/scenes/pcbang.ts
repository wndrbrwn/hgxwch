// 신촌 사거리 PC방 (4막). 옛 호프집 자리라 벽 아래가 나무 판이다. 가운데 통로, 양쪽 벽을 보고 앉은 손님들.
// 걷기 장면과 정지 화면이 같은 방을 카메라만 바꿔 찍는다. 얼굴은 어디에도 만들지 않는다 (뒤통수뿐).
import { MeshBuilder, multiply, place, rng, rotationY, translation, type Atlas, type Camera, type Light, type Tile, type V3 } from "../room3d/engine";
import { brick, grain, layers, stains, text } from "./paint";
import type { SceneDef } from "./SceneCanvas";

const ROWS = [3, 5, 7, 9, 11, 13, 15] as const;
export const EMPTY_ROW = 15;
const CHAIR_X = 1.15;
const WALL = 2.3;
const FAR = 18.5;
const CEIL = 2.45;
/** 정전 때 다른 모니터들이 남기는 밝기 */
const DARK_GLOW = 0.05;
const HALF_PI = Math.PI / 2;
/** 빈자리 모니터에 스스로 쳐지는 말 (act4 ev_arrive screen_insert) */
export const EMPTY_SEAT_TEXT = "회사에서 잠깐 들어왔소.";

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
  /** 빈자리 모니터에 쳐진 글자 수 */
  typed(t: number): number;
}

type Side = -1 | 1;
/** 자리 → 세상. 자리 안에서는 -z가 모니터 쪽 */
const seatAt = (side: Side, row: number) => place(side * CHAIR_X, 0, -row, side === 1 ? -HALF_PI : HALF_PI);

/** 뒤에서 비스듬히 찍는 카메라. 자리 주인의 어깨 너머로 모니터가 보인다 */
function behind(side: Side, row: number, lean = 0.55, back = 1.0, y = 1.5): Camera {
  const pos: V3 = [side * (CHAIR_X - back), y, -row + lean];
  const tx = side * (CHAIR_X + 0.55) - pos[0];
  const tz = -row - pos[2];
  return { pos, yaw: Math.atan2(-tx, -tz), pitch: -0.24, fov: 0.82 };
}

/** 정지 화면 id → 카메라 (game/stills.ts). 여기 없는 그림은 예전 그림 파일을 쓴다 */
export const SHOTS: Readonly<Record<string, Camera>> = {
  pcbang_entrance: { pos: [0.35, 1.62, 1.1], yaw: 0.05, pitch: -0.07, fov: 1.0 },
  chulgeun_seat: behind(1, EMPTY_ROW, 0.75, 1.15, 1.5),
  sysop_back: behind(1, 13),
  britpop_back: behind(1, 11, -0.55),
  byeolsatang_back: behind(-1, 13, -0.6),
  dawn3am_back: behind(-1, 11),
  eunhasu_hands: behind(-1, 9, 0.75, 0.55, 1.62),
  seat_23_back: behind(-1, EMPTY_ROW, 0.18, 1.35, 1.34),
  tracker_laptop: { pos: [0.98, 1.36, -13.62], yaw: -1.32, pitch: -0.42, fov: 0.72 },
  laptop_lit: { pos: [0.86, 1.42, -13.5], yaw: -1.2, pitch: -0.36, fov: 0.85 },
  laptop_dark: { pos: [0.35, 1.5, -13.3], yaw: -1.1, pitch: -0.24, fov: 0.95 },
  counter_desk: { pos: [0.1, 1.5, -15.4], yaw: 0.02, pitch: -0.1, fov: 0.95 },
  counter_phone: { pos: [0.95, 1.62, -16.35], yaw: 0.46, pitch: -0.52, fov: 0.75 },
};

interface Look {
  coat: string;
  hair: string;
  longHair?: boolean;
}
/** 자리 주인. 회원 다섯과 23번 말고는 모르는 손님 */
const LOOKS: Readonly<Record<string, Look>> = {
  "1:13": { coat: "#27406e", hair: "#15120f" }, // 0000: 점퍼
  "1:11": { coat: "#4a4640", hair: "#2a1a10" }, // 브릿팝: 체크 목도리
  "-1:13": { coat: "#b8bcc6", hair: "#2a1712", longHair: true }, // 별사탕: 은빛 패딩
  "-1:11": { coat: "#3c4a44", hair: "#101010" }, // 새벽세시: 근무복 위 점퍼
  "-1:9": { coat: "#33303a", hair: "#0c0a0b", longHair: true }, // 은하수
  "-1:15": { coat: "#121216", hair: "#070708" }, // 23번
};

export function pcbang(live: PcbangLive): SceneDef {
  const T: Record<string, Tile> = {};
  const paintTerm = (n: number) => (c: CanvasRenderingContext2D, w: number, h: number) => {
    c.fillStyle = "#0000a8";
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#a8a8a8";
    c.fillRect(0, 0, w, 10);
    const s = [...EMPTY_SEAT_TEXT].slice(0, n).join("");
    text(c, s.slice(0, 7), 6, 34, "#ffffff", 16);
    text(c, s.slice(7), 6, 52, "#ffffff", 16);
    c.fillStyle = "#e0e0e0";
    const line2 = n > 7;
    c.font = '16px "NeoDunggeunmo", monospace';
    c.fillRect(8 + c.measureText(line2 ? s.slice(7) : s).width, line2 ? 52 : 34, 8, 15);
  };
  return {
    prepaint(a: Atlas) {
      T.floor = a.add(64, 64, (c, w, h) => {
        grain("#565148", 0.18, 41)(c, w, h);
        c.fillStyle = "rgba(0,0,0,.28)";
        c.fillRect(0, 0, w, 1);
        c.fillRect(0, 0, 1, h);
        c.fillStyle = "rgba(255,255,255,.05)";
        c.fillRect(1, 1, 31, 31);
        c.fillRect(32, 32, 32, 32);
        stains(3, 6)(c, w, h);
      });
      T.ceil = a.add(64, 64, (c, w, h) => {
        grain("#6e6d66", 0.12, 42)(c, w, h);
        c.fillStyle = "rgba(0,0,0,.3)";
        c.fillRect(0, 0, w, 1);
        c.fillRect(0, 0, 1, h);
        c.fillStyle = "rgba(90,60,20,.18)"; // 담배 연기에 누렇게
        c.fillRect(20, 14, 34, 28);
      });
      T.wall = a.add(64, 64, layers(grain("#7a7460", 0.12, 43), stains(9, 8, "rgba(60,40,10,.14)")));
      // 호프집 나무 판
      T.wood = a.add(64, 64, (c, w, h) => {
        grain("#4d3320", 0.22, 44)(c, w, h);
        c.fillStyle = "#23160c";
        for (let x = 0; x < w; x += 16) c.fillRect(x, 0, 1, h);
        c.fillRect(0, 0, w, 3);
      });
      T.brick = a.add(64, 64, brick(45));
      T.desk = a.add(32, 32, grain("#6a5a44", 0.2, 46));
      T.beige = a.add(32, 32, layers(grain("#a49b84", 0.08, 47), stains(4, 3)));
      T.dark = a.add(16, 16, grain("#17171a", 0.3, 48));
      T.chair = a.add(16, 16, grain("#2b2f3b", 0.25, 49));
      T.light = a.add(16, 16, grain("#f4fff6", 0.02, 50));
      T.part = a.add(16, 16, grain("#4a5060", 0.15, 51));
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
      T.jacket = a.add(32, 32, (c, w, h) => {
        grain("#30343f", 0.12, 61)(c, w, h);
        c.fillStyle = "#23262f";
        c.fillRect(15, 6, 2, 26);
        c.fillRect(4, 0, 24, 3);
      });
      T.scarf = a.add(16, 16, (c, w, h) => {
        grain("#8a2f2a", 0.1, 62)(c, w, h);
        c.fillStyle = "#d8c8a0";
        for (let i = 0; i < 16; i += 5) {
          c.fillRect(i, 0, 1, h);
          c.fillRect(0, i, w, 1);
        }
      });
      T.skin = a.add(16, 16, grain("#a87f62", 0.1, 66));
      T.white = a.add(16, 16, grain("#e6e0cf", 0.05, 63));
      T.red = a.add(16, 16, grain("#a83226", 0.1, 64));
      const strangers = ["#5a4a3a", "#2f4a3a", "#6a3434", "#3a3a4a", "#74705f"];
      for (const s of [-1, 1] as const)
        for (const row of ROWS) {
          const k = `${s}:${row}`;
          const look = LOOKS[k] ?? { coat: strangers[Math.floor(r() * strangers.length)]!, hair: r() < 0.3 ? "#3a2418" : "#141110" };
          T[`coat${k}`] = a.add(16, 16, grain(look.coat, 0.14, row + s));
          T[`hair${k}`] = a.add(16, 16, grain(look.hair, 0.35, row * 3 + s));
        }
    },
    build(mesh, atlas) {
      const t = T as Record<string, Tile>;
      const b = new MeshBuilder();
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
      const fixtures = [-1, -4.5, -8, -11.5, -15];
      for (const z of fixtures) b.box([-0.5, CEIL - 0.06, z - 0.1], [0.5, CEIL, z + 0.1], { bottom: t.light!, all: t.beige! }, { glow: 1 });
      // 카운터: 컵라면 선반, 요금표, 전화
      b.box([-1.5, 0, -17.3], [1.3, 1.05, -16.9], { front: t.wood!, all: t.desk! }, { size: 1 });
      b.quad([-1.7, 2.2, -FAR + 0.01], [0.3, 2.2, -FAR + 0.01], [0.3, 1.15, -FAR + 0.01], [-1.7, 1.15, -FAR + 0.01], t.shelf!, { glow: 0.25 });
      b.quad([0.55, 2.1, -FAR + 0.01], [1.55, 2.1, -FAR + 0.01], [1.55, 1.6, -FAR + 0.01], [0.55, 1.6, -FAR + 0.01], t.price!, { glow: 0.15 });
      b.box([-2.2, 2.05, -FAR + 0.02], [-1.75, 2.28, -FAR + 0.08], { front: t.exit!, all: t.dark! }, { glow: 0.8 });
      b.box([0.4, 1.05, -17.22], [0.72, 1.13, -16.98], t.red!);
      b.box([0.36, 1.14, -17.2], [0.44, 1.2, -17.0], t.red!);
      b.box([0.68, 1.14, -17.2], [0.76, 1.2, -17.0], t.red!);
      b.box([0.42, 1.15, -17.14], [0.7, 1.19, -17.06], t.red!);
      b.box([0.48, 1.13, -17.12], [0.64, 1.14, -17.0], t.white!);

      const person = (k: string, longHair: boolean) => {
        const coat = t[`coat${k}`]!;
        b.box([-0.25, 0.46, -0.16], [0.25, 1.04, 0.12], coat);
        b.box([-0.2, 1.02, -0.12], [0.2, 1.1, 0.08], coat);
        b.box([-0.34, 0.68, -0.5], [-0.22, 0.98, 0.04], coat);
        b.box([0.22, 0.68, -0.5], [0.34, 0.98, 0.04], coat);
        b.box([-0.2, 0.4, -0.5], [0.2, 0.52, 0.0], t.dark!);
        if (k === "1:11") b.box([-0.17, 1.04, -0.17], [0.17, 1.16, 0.13], t.scarf!, { size: 0.34, cell: 0.2 });
        if (longHair) b.box([-0.14, 0.92, 0.02], [0.14, 1.25, 0.15], t[`hair${k}`]!);
      };
      const headMesh = (k: string) => {
        const h = new MeshBuilder();
        const hair = t[`hair${k}`]!;
        // 목, 귀, 뺨 옆선. 앞쪽은 살색 판 하나뿐이고 눈코입은 없다
        h.cylinder(0, -0.09, 0, 0.06, 0.06, 0.13, t.skin!, null, {}, 7);
        h.cylinder(0, 0.01, 0, 0.092, 0.128, 0.11, hair, null, {}, 9);
        h.cylinder(0, 0.12, 0, 0.128, 0.112, 0.09, hair, null, {}, 9);
        h.cylinder(0, 0.21, 0, 0.112, 0.05, 0.05, hair, hair, {}, 9);
        h.box([-0.085, 0.0, -0.135], [0.085, 0.16, -0.05], t.skin!);
        h.box([-0.142, 0.07, -0.035], [-0.118, 0.13, 0.01], t.skin!);
        h.box([0.118, 0.07, -0.035], [0.142, 0.13, 0.01], t.skin!);
        return mesh(h);
      };
      const heads: { mesh: ReturnType<typeof mesh>; model: Float32Array; side: Side; row: number }[] = [];
      const games = [t.game0!, t.game1!, t.game0!, t.game2!, t.game1!];
      const g = rng(65);
      for (const side of [-1, 1] as const)
        for (const row of ROWS) {
          const k = `${side}:${row}`;
          const empty = side === 1 && row === EMPTY_ROW;
          const seat23 = side === -1 && row === EMPTY_ROW;
          const member = LOOKS[k] !== undefined;
          b.at(seatAt(side, row), () => {
            b.box([-0.92, 0.68, -1.14], [0.92, 0.73, -0.42], t.desk!, { size: 0.8 });
            b.box([0.94, 0, -1.14], [0.98, 1.25, -0.3], t.part!);
            // 배불뚝이 모니터
            b.box([-0.25, 0.73, -0.98], [0.25, 0.77, -0.68], t.beige!);
            b.box([-0.27, 0.77, -0.94], [0.27, 1.23, -0.66], t.beige!);
            b.box([-0.2, 0.82, -1.14], [0.2, 1.16, -0.94], t.beige!);
            const tile = empty ? t.term! : seat23 ? t.off! : member ? t.game2! : games[Math.floor(g() * games.length)]!;
            b.quad([-0.22, 1.19, -0.655], [0.22, 1.19, -0.655], [0.22, 0.84, -0.655], [-0.22, 0.84, -0.655], tile, { glow: seat23 ? 0 : 1, cell: 1 });
            b.box([-0.24, 0.73, -0.62], [0.24, 0.76, -0.46], { top: t.keys!, all: t.beige! });
            // 의자
            b.box([-0.24, 0.4, -0.25], [0.24, 0.46, 0.2], t.chair!);
            b.box([-0.22, 0.5, 0.16], [0.22, 0.92, 0.21], t.chair!);
            b.box([-0.03, 0, -0.05], [0.03, 0.4, 0.01], t.dark!);
            if (empty) {
              // 의자에 걸린 양복 윗도리
              b.box([-0.25, 0.46, 0.12], [0.25, 0.98, 0.25], t.jacket!);
              b.box([-0.33, 0.5, 0.14], [-0.24, 0.95, 0.23], t.jacket!);
              b.box([0.24, 0.5, 0.14], [0.33, 0.95, 0.23], t.jacket!);
            } else person(k, LOOKS[k]?.longHair === true);
            if (g() < 0.5) b.cylinder(0.45, 0.73, -0.55, 0.04, 0.05, 0.1, t.red!, t.white!, {}, 6); // 컵라면
            if (k === "1:13" && live.laptop) {
              // 가방에서 꺼낸 노트북. 정전 때는 이 화면만 남으므로 어두워진 만큼 되돌려 밝힌다
              const up = live.laptop === "midnight" ? 1 / DARK_GLOW : 1;
              b.box([-0.82, 0.73, -0.86], [-0.42, 0.755, -0.56], { top: t.keys!, all: t.dark! });
              b.box([-0.82, 0.755, -0.89], [-0.42, 1.03, -0.865], t.dark!);
              b.quad([-0.8, 1.015, -0.852], [-0.44, 1.015, -0.852], [-0.44, 0.775, -0.852], [-0.8, 0.775, -0.852], t.lap!, { glow: 1, cell: 1, tint: [up, up, up] });
            }
            if (k === "-1:9") b.box([0.28, 0.73, -0.6], [0.42, 0.75, -0.46], t.white!); // 작은 수첩
            if (k === "-1:13") b.box([-0.6, 0.73, -0.7], [-0.3, 0.78, -0.46], t.red!); // 앨범
            if (k === "-1:11") b.box([0.35, 0.73, -0.75], [0.55, 0.85, -0.55], t.part!); // 디스켓 통
          });
          if (!empty) heads.push({ mesh: headMesh(k), model: multiply(seatAt(side, row), translation(0, 1.12, -0.05)), side, row });
        }
      const world = mesh(b);
      let typed = 0;
      return (time) => {
        const n = Math.min([...EMPTY_SEAT_TEXT].length, live.typed(time));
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
        const lights: Light[] = near.filter((f) => f.on).map((f) => ({ pos: [0, CEIL - 0.25, f.z] as V3, color: [1.0, 1.14, 0.98] as V3, radius: 3 }));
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
            time,
          },
          items: [
            { mesh: world },
            // 손님들 머리는 게임에 맞춰 조금씩 움직인다. 23번은 움직이지 않는다
            ...heads.map((h) => ({
              mesh: h.mesh,
              model: multiply(h.model, rotationY(h.side === -1 && h.row === EMPTY_ROW ? -turn * 1.45 : Math.sin(time * 0.7 + h.row * 2 + h.side) * 0.07)),
            })),
          ],
        };
      };
    },
  };
}
