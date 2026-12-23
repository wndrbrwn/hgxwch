// 타이틀: 눈 오는 골목. 반지하 창에서 모니터 빛이 새고, 길 끝에 공중전화가 켜져 있다.
// 전화 부스의 사람은 처음부터 거기 있다. 어느 순간 없다. 소리도 움직임도 없이, 아무도 설명하지 않는다.
import { MeshBuilder, place, rng, translation, type Atlas, type Light, type Tile, type V3 } from "../room3d/engine";
import { cable, rbox } from "./props";
import { loft, tube } from "./people";
import type { SceneDef } from "./SceneCanvas";
import { grain, layers, sign, stains, text } from "./paint";
import { INK_NIGHT } from "../room3d/ink";
import { aged, bricks, concrete, snow } from "../room3d/materials";

/** 부스가 비는 때 (타이틀을 켜 둔 초). 돌아오지 않는다 */
export const BOOTH_EMPTY_SEC = 48;

export const VOLUME = { x0: -2.2, x1: 4, y: 4, z0: -13, z1: 4.5 } as const;
const FLAKES = 170;

/** 카메라: 삼각대 없이 들고 있다. 아주 느리게 숨 쉬듯 흔들린다 */
export function alleyCamera(t: number) {
  return {
    pos: [1.05 + Math.sin(t * 0.31) * 0.015, 1.18 + Math.sin(t * 0.52) * 0.012, 3.5] as V3,
    yaw: 0.2 + Math.sin(t * 0.23) * 0.008,
    pitch: -0.015 + Math.sin(t * 0.37) * 0.006,
    fov: 0.92,
  };
}

/** 2007년에 남은 것. 엔딩마다 다르고, 왜인지는 말하지 않는다 */
export interface Later {
  /** 반지하 창: 꺼짐 / 모니터 빛 / 방 불 */
  window: "dark" | "screen" | "lamp";
  booth: "gone" | "empty" | "someone";
}
export const LATER: Readonly<Record<string, Later>> = {
  A: { window: "screen", booth: "gone" },
  B: { window: "dark", booth: "gone" },
  C: { window: "lamp", booth: "gone" },
  D: { window: "lamp", booth: "empty" },
  bad: { window: "dark", booth: "someone" },
};

/** later가 없으면 1999년 눈 오는 밤, 있으면 2007년 같은 자리의 새벽 */
/**
 * 이어서 접속할 때 그 사람이 서 있는 자리 [x, z, 바라보는 x, z]. 밤이 갈수록 반지하 창에 가까워진다.
 * 첫 밤은 전화 부스 안이다. 다가오는 모습은 보이지 않는다. 다시 켜면 거기 있을 뿐이다.
 */
export const STANDS: Readonly<Record<string, readonly [number, number, number, number]>> = {
  n2: [1.16, -7.1, -2.2, -0.6],
  n3: [-0.75, -3.9, -2.2, -0.6],
  n4: [-1.45, -0.55, -2.2, -0.62],
  n5: [-1.45, -0.55, -2.2, -0.62],
};

export function alley(later?: Later, night = "n1"): SceneDef {
  const T: Record<string, Tile> = {};
  return {
    prepaint(a: Atlas) {
      T.brick = a.add(256, 256, aged(bricks([150, 74, 54], 3, 20), 5, 0.8));
      T.wall = a.add(256, 256, aged(concrete([126, 124, 116], 7), 8, 1));
      T.road = a.add(256, 256, snow(11, 0.5));
      T.snow = a.add(256, 256, snow(21, 0));
      T.dark = a.add(16, 16, grain("#17181b", 0.3, 2));
      T.metal = a.add(16, 32, layers(grain("#5b5d60", 0.2, 6), stains(2, 4)));
      T.sky = a.add(16, 16, grain("#ffffff", 0, 1));
      // 반지하 창: 커튼 틈으로 파란 모니터 빛. 창틀과 방범창
      T.window = a.add(96, 40, (c, w, h) => {
        grain("#2741a8", 0.18, 9)(c, w, h);
        c.fillStyle = "#6f8dff";
        c.fillRect(34, 16, 26, 20);
        c.fillStyle = "#cfdcff";
        c.fillRect(38, 20, 18, 1);
        c.fillRect(38, 24, 12, 1);
        c.fillRect(38, 28, 15, 1);
        c.fillStyle = "#141a3a"; // 모니터 앞에 앉은 머리와 어깨
        c.fillRect(42, 23, 11, 10);
        c.fillRect(37, 32, 21, 8);
        c.fillStyle = "#1a2350";
        c.fillRect(0, 0, 17, h);
        c.fillRect(76, 0, 20, h);
        c.fillStyle = "#101010";
        c.fillRect(0, 0, w, 2);
        c.fillRect(0, h - 2, w, 2);
        for (let x = 0; x < w; x += 12) c.fillRect(x, 0, 2, h);
        c.fillRect(0, h / 2, w, 1);
      });
      if (later && later.window !== "screen")
        a.repaint(T.window, (c, w, h) => {
          grain(later.window === "lamp" ? "#c79f5c" : "#14161c", 0.12, 9)(c, w, h);
          c.fillStyle = later.window === "lamp" ? "#9c7840" : "#1b1e26";
          c.fillRect(0, 0, 17, h);
          c.fillRect(76, 0, 20, h);
          c.fillStyle = "#101010";
          c.fillRect(0, 0, w, 2);
          c.fillRect(0, h - 2, w, 2);
          for (let x = 0; x < w; x += 12) c.fillRect(x, 0, 2, h);
          c.fillRect(0, h / 2, w, 1);
        });
      T.lit = a.add(48, 48, (c, w, h) => {
        grain("#c9a35a", 0.1, 12)(c, w, h);
        c.fillStyle = "#a57f3f";
        c.fillRect(0, 0, 14, h);
        c.fillStyle = "#3a2a18";
        c.fillRect(w / 2 - 1, 0, 2, h);
        c.fillRect(0, 0, w, 2);
      });
      T.unlit = a.add(48, 48, (c, w, h) => {
        grain("#1a1d26", 0.2, 13)(c, w, h);
        c.fillStyle = "#33363d";
        c.fillRect(w / 2 - 1, 0, 2, h);
        c.fillRect(0, 0, w, 2);
      });
      T.shopSign = a.add(192, 40, sign("초록슈퍼", "#2c7a4a", "#f2f0d8", 32));
      T.shop = a.add(192, 96, (c, w, h) => {
        // 형광등 아래 진열장과 문. 안에는 아무도 없다
        grain("#cfe0cf", 0.06, 15)(c, w, h);
        const r = rng(33);
        const cols = ["#b8433a", "#d8b13c", "#3f6fb0", "#e8e3d2", "#4c8a52", "#c87a3a", "#8a5a94"];
        for (let s = 0; s < 4; s++) {
          c.fillStyle = "#7d8a80";
          c.fillRect(0, 30 + s * 18, 128, 2);
          for (let x = 2; x < 126; ) {
            const bw = 4 + Math.floor(r() * 5);
            const bh = 7 + Math.floor(r() * 6);
            c.fillStyle = cols[Math.floor(r() * cols.length)]!;
            if (r() < 0.86) c.fillRect(x, 30 + s * 18 - bh, bw - 1, bh);
            x += bw;
          }
        }
        c.fillStyle = "#ffffff";
        c.fillRect(0, 4, w, 3);
        c.fillStyle = "#39423c";
        c.fillRect(130, 0, 3, h);
        c.fillRect(186, 0, 3, h);
        c.fillRect(64, 0, 2, h);
        c.fillStyle = "#a8322a";
        c.fillRect(140, 34, 40, 20);
        text(c, "담배", 144, 36, "#fff6e0", 16);
        c.fillStyle = "#e8d23c";
        c.fillRect(8, 78, 58, 18);
        text(c, "라면입하", 5, 79, "#8a1f1a", 16);
      });
      if (later) {
        // 내려진 셔터와 임대 종이, 불 꺼진 간판
        a.repaint(T.shop, (c, w, h) => {
          grain("#6d7276", 0.1, 15)(c, w, h);
          for (let y = 0; y < h; y += 5) {
            c.fillStyle = "#4c5054";
            c.fillRect(0, y, w, 1);
          }
          stains(16, 12, "rgba(70,40,20,.22)")(c, w, h);
          c.fillStyle = "#e8e2cc";
          c.fillRect(66, 26, 72, 40);
          text(c, "임대", 86, 28, "#a02020", 16);
          text(c, "문의환영", 70, 46, "#202020", 16);
        });
        a.repaint(T.shopSign, sign("초록슈퍼", "#2b4a38", "#8f9484", 32));
        a.repaint(T.road, aged(concrete([92, 94, 98], 11), 12, 0.8));
        a.repaint(T.snow, concrete([112, 110, 106], 21));
      }
      T.booth = a.add(48, 96, (c, w, h) => {
        grain("#9fb3b8", 0.06, 17)(c, w, h);
        c.fillStyle = "#2f5f7a";
        c.fillRect(0, 0, 4, h);
        c.fillRect(w - 4, 0, 4, h);
        c.fillRect(0, 60, w, 3);
        c.fillStyle = "#33424a"; // 전화기
        c.fillRect(16, 30, 18, 26);
        c.fillStyle = "#d9d2b0";
        c.fillRect(20, 34, 10, 5);
      });
      T.boothSign = a.add(80, 20, sign("공중전화", "#1f4f8a", "#ffffff", 16));
      T.poster = a.add(64, 48, (c, w, h) => {
        grain("#d8d2bf", 0.12, 19)(c, w, h);
        text(c, "하숙", 16, 2, "#a02020", 16);
        text(c, "보증금 X", 0, 18, "#202020", 16);
        text(c, "학생환영", 0, 32, "#202020", 16);
      });
      T.pcbang = a.add(64, 128, (c, w, h) => {
        grain("#2a2f6a", 0.1, 20)(c, w, h);
        text(c, "PC", w / 2, 8, "#ffe35a", 32, "center");
        text(c, "방", w / 2, 44, "#ffe35a", 32, "center");
        text(c, "2층", w / 2, 84, "#ffffff", 16, "center");
        text(c, "24시간", w / 2, 104, "#ff8f8f", 16, "center");
      });
      T.coat = a.add(16, 32, grain("#22242b", 0.25, 22));
      T.hair = a.add(16, 16, grain("#0c0b0b", 0.4, 23));
      T.crate = a.add(32, 32, (c, w, h) => {
        grain("#2f6b45", 0.12, 24)(c, w, h);
        c.fillStyle = "#1a3a26";
        for (let x = 3; x < w; x += 7) c.fillRect(x, 8, 4, 16);
      });
    },
    build(mesh, _atlas, shade) {
      const b = new MeshBuilder();
      const t = T as Record<string, Tile>;
      const L = -2.2;
      const R = 3.6;
      const far = -13;
      // 길과 눈더미
      b.quad([L, 0, far], [R, 0, far], [R, 0, 6], [L, 0, 6], t.road!, { size: 2.2, cell: 0.7 });
      b.box([L, 0, far], [L + 0.18, 0.1, 5], { all: t.snow! }, { size: 1, cell: 1 });
      b.box([R - 0.3, 0, -6.8], [R, 0.16, far], { all: t.snow! }, { size: 1, cell: 1 });
      // 왼쪽: 빨간 벽돌 다세대. 아래 반지하 창
      b.quad([L, 5.5, 6], [L, 5.5, -8], [L, 0, -8], [L, 0, 6], t.brick!, { size: 1.6, cell: 0.7 });
      b.quad([L, 5.5, -8], [L - 3, 5.5, -8], [L - 3, 0, -8], [L, 0, -8], t.brick!, { size: 1.6 });
      b.box([L - 0.02, 0.16, -1.35], [L + 0.05, 0.84, 0.15], { right: null, all: t.metal! });
      b.quad([L + 0.052, 0.8, 0.1], [L + 0.052, 0.8, -1.3], [L + 0.052, 0.2, -1.3], [L + 0.052, 0.2, 0.1], t.window!, { glow: later?.window === "dark" ? 0.2 : 1, cell: 2 });
      for (const [z, lit] of [[1.6, 0], [-1.2, 0], [-4, 0], [-6.6, 1]] as const)
        for (const y of [2.1, 4.1]) {
          const on = lit === 1 && y < 3 && !later;
          b.quad([L + 0.02, y + 1, z + 0.55], [L + 0.02, y + 1, z - 0.55], [L + 0.02, y, z - 0.55], [L + 0.02, y, z + 0.55], on ? t.lit! : t.unlit!, { glow: on ? 0.9 : 0 });
          b.box([L, y - 0.1, z - 0.62], [L + 0.12, y - 0.02, z + 0.62], t.snow!, { size: 1 });
        }
      // 창틀 살, 방범창, 계량기, 빗물 홈통, 실외기, 우편함
      for (const [z, k] of [[1.6, 0], [-1.2, 1], [-4, 2], [-6.6, 3]] as const)
        for (const y of [2.1, 4.1]) {
          rbox(b, [L, y - 0.03, z - 0.6], [L + 0.07, y + 0.02, z + 0.6], 0.008, t.metal!);
          rbox(b, [L, y + 0.98, z - 0.6], [L + 0.07, y + 1.03, z + 0.6], 0.008, t.metal!);
          for (const e of [-0.6, 0.55, -0.02]) b.box([L, y, z + e], [L + 0.05, y + 1, z + e + 0.045], t.metal!);
          if (y < 3) for (let i = 0; i < 7; i++) tube(b, [L + 0.11, y - 0.02, z - 0.5 + i * 0.165], [L + 0.11, y + 1, z - 0.5 + i * 0.165], 0.009, 0.009, t.dark!, {}, 4);
          if (k === 1 && y > 3) {
            rbox(b, [L, y - 0.6, z - 0.35], [L + 0.3, y - 0.12, z + 0.4], 0.02, t.metal!);
            loft(b, [[y - 0.12, 0.13, 0.36, z, L + 0.15], [y - 0.07, 0.1, 0.32, z, L + 0.15]], t.snow!, {}, 9);
          }
        }
      tube(b, [L + 0.07, 0.1, -5.3], [L + 0.07, 5.5, -5.3], 0.045, 0.045, t.metal!, {}, 7);
      tube(b, [L + 0.07, 0.1, -5.3], [L + 0.25, 0.04, -5.3], 0.045, 0.05, t.metal!, {}, 7);
      for (const z of [-1.75, -1.98]) {
        rbox(b, [L, 1.25, z - 0.09], [L + 0.09, 1.5, z + 0.09], 0.01, t.metal!);
        loft(b, [[1.33, 0.02, 0.055, z, L + 0.1], [1.45, 0.02, 0.055, z, L + 0.1]], t.unlit!, {}, 8);
      }
      cable(b, [L + 0.04, 1.5, -1.8], [L + 0.04, 3.3, -3.1], 0.12, t.dark!, 0.008);
      for (let i = 0; i < 3; i++) rbox(b, [L, 1.1 + i * 0.17, 0.72], [L + 0.08, 1.25 + i * 0.17, 0.98], 0.008, t.crate!, { tint: [1.6, 0.6, 0.6] });
      // 쓰레기 봉투와 연탄재
      for (const [x, z, r2] of [[L + 0.36, -6.1, 0.2], [L + 0.62, -6.35, 0.16], [L + 0.34, -6.62, 0.17]] as const)
        loft(b, [[0.02, r2 * 0.9, r2 * 0.8, z, x], [r2 * 0.7, r2, r2, z, x], [r2 * 1.35, r2 * 0.6, r2 * 0.55, z, x], [r2 * 1.6, r2 * 0.12, r2 * 0.12, z, x], [r2 * 1.95, r2 * 0.25, r2 * 0.2, z, x]], t.dark!, { tint: [1.6, 1.6, 1.9] }, 9);
      for (let i = 0; i < 5; i++) loft(b, [[(i >> 1) * 0.15, 0.075, 0.075, 0.95 + (i % 2) * 0.16, L + 0.3], [(i >> 1) * 0.15 + 0.14, 0.075, 0.075, 0.95 + (i % 2) * 0.16, L + 0.3]], t.wall!, { tint: [1.35, 1.15, 1] }, 11);
      // 가스관, 전단지
      b.box([L, 0, -2.25], [L + 0.06, 5.5, -2.19], t.metal!, { tint: [1.1, 0.95, 0.4] });
      b.quad([L + 0.02, 1.62, -2.6], [L + 0.02, 1.62, -3.25], [L + 0.02, 1.12, -3.25], [L + 0.02, 1.12, -2.6], t.poster!);
      // 오른쪽: 슈퍼. 형광등만 켜져 있다
      const sx = 2.5;
      b.quad([sx, 2.15, -6.2], [sx, 2.15, -1.6], [sx, 0.1, -1.6], [sx, 0.1, -6.2], t.shop!, { glow: later ? 0 : 1, cell: 1.2 });
      b.quad([sx - 0.25, 2.75, -6.4], [sx - 0.25, 2.75, -1.4], [sx - 0.25, 2.15, -1.4], [sx - 0.25, 2.15, -6.4], t.shopSign!, { glow: later ? 0 : 0.85, cell: 1.2 });
      b.box([sx - 0.25, 2.12, -6.4], [R + 2, 2.8, -1.4], { left: null, all: t.wall! }, { size: 1.2 });
      b.box([sx - 0.3, 2.8, -6.4], [R + 2, 2.88, -1.4], t.snow!, { size: 1 });
      b.box([sx, 2.8, -6.4], [R + 2, 6, -1.4], t.wall!, { size: 1.6, cell: 0.8, tint: [0.6, 0.6, 0.66] });
      b.box([sx, 0, -1.6], [R + 2, 2.2, -1.4], t.wall!, { size: 1.4 });
      b.box([sx, 0, -6.4], [R + 2, 2.2, -6.2], t.wall!, { size: 1.4 });
      // 가게 앞: 차양 살, 평상, 뽑기 기계
      for (let i = 0; i < 6; i++) tube(b, [sx, 2.14, -1.9 - i * 0.82], [sx - 0.45, 1.98, -1.9 - i * 0.82], 0.012, 0.012, t.metal!, {}, 4);
      b.quad([sx - 0.46, 1.98, -6.3], [sx, 2.15, -6.3], [sx, 2.15, -1.5], [sx - 0.46, 1.98, -1.5], t.snow!, { size: 1, tint: [0.7, 0.85, 0.75] });
      b.quad([sx - 0.46, 1.975, -1.5], [sx, 2.145, -1.5], [sx, 2.145, -6.3], [sx - 0.46, 1.975, -6.3], t.crate!, { size: 0.5 });
      rbox(b, [sx - 0.62, 0.3, -5.9], [sx - 0.08, 0.36, -4.7], 0.015, t.wall!, { tint: [1, 0.75, 0.5] });
      for (const [x, z] of [[sx - 0.57, -5.8], [sx - 0.13, -5.8], [sx - 0.57, -4.8], [sx - 0.13, -4.8]] as const) b.box([x - 0.025, 0, z - 0.025], [x + 0.025, 0.31, z + 0.025], t.dark!);
      rbox(b, [sx - 0.4, 0, -3.2], [sx - 0.06, 0.62, -2.85], 0.02, t.crate!, { tint: [2.4, 0.5, 0.5] });
      loft(b, [[0.62, 0.15, 0.15, -3.02, sx - 0.23], [0.72, 0.17, 0.17, -3.02, sx - 0.23], [0.9, 0.14, 0.14, -3.02, sx - 0.23], [0.96, 0.06, 0.06, -3.02, sx - 0.23]], t.window!, { tint: [1.4, 1.2, 0.9] }, 11);
      for (let i = 0; i < 3; i++) b.box([sx - 0.5, i * 0.27, -2.3], [sx - 0.06, i * 0.27 + 0.25, -1.85], t.crate!);
      // 세로 간판
      b.box([1.95, 3, -6.75], [2.5, 4.5, -6.6], { all: t.pcbang! }, { glow: later ? 0 : 0.7, cell: 1 });
      // 길 끝 벽과 공중전화 (안쪽이 밝다)
      b.quad([L - 3, 5, far], [R + 3, 5, far], [R + 3, 0, far], [L - 3, 0, far], t.wall!, { size: 2, cell: 1, tint: [0.5, 0.5, 0.58] });
      const bx = -0.75;
      const bz = -9.4;
      if (later?.booth !== "gone") {
      b.quad([bx - 0.5, 2.1, bz - 0.9], [bx + 0.5, 2.1, bz - 0.9], [bx + 0.5, 0.08, bz - 0.9], [bx - 0.5, 0.08, bz - 0.9], t.booth!, { glow: 0.85, cell: 1 });
      b.quad([bx - 0.5, 2.1, bz], [bx - 0.5, 2.1, bz - 0.9], [bx - 0.5, 0.08, bz - 0.9], [bx - 0.5, 0.08, bz], t.booth!, { glow: 0.6 });
      b.quad([bx + 0.5, 2.1, bz - 0.9], [bx + 0.5, 2.1, bz], [bx + 0.5, 0.08, bz], [bx + 0.5, 0.08, bz - 0.9], t.booth!, { glow: 0.6 });
      b.box([bx - 0.55, 2.1, bz - 0.95], [bx + 0.55, 2.38, bz + 0.05], { front: t.boothSign!, all: t.metal! }, { glow: 0.8, cell: 2 });
      b.box([bx - 0.57, 2.38, bz - 0.97], [bx + 0.57, 2.46, bz + 0.07], t.snow!);
      for (const x of [bx - 0.53, bx + 0.48]) b.box([x, 0, bz - 0.02], [x + 0.05, 2.1, bz + 0.03], t.metal!, { tint: [0.4, 0.7, 1] });
      } else {
        // 부스가 있던 자리만 바닥이 밝다
        b.quad([bx - 0.55, 0.01, bz - 0.95], [bx + 0.55, 0.01, bz - 0.95], [bx + 0.55, 0.01, bz + 0.05], [bx - 0.55, 0.01, bz + 0.05], t.wall!, { tint: [1.3, 1.3, 1.3] });
      }
      // 전봇대와 전선, 가로등
      b.cylinder(1.55, 0, -7.6, 0.13, 0.1, 6, t.metal!, null, {}, 6);
      b.box([0.9, 3.55, -7.62], [1.6, 3.6, -7.56], t.metal!);
      b.box([0.75, 3.46, -7.7], [1.05, 3.56, -7.48], { bottom: later ? t.dark! : t.sky!, all: t.dark! }, { glow: later ? 0 : 1, tint: [1, 0.72, 0.4] });
      for (const [y, x] of [[4.7, -2.2], [4.9, -2.2], [5.1, 3.4]] as const)
        b.quad([Math.min(1.55, x), y + 0.012, -7.6 + (x < 0 ? 5 : 0)], [Math.max(1.55, x), y + 0.012, -7.6 + (x < 0 ? 0 : 6)], [Math.max(1.55, x), y - 0.012, -7.6 + (x < 0 ? 0 : 6)], [Math.min(1.55, x), y - 0.012, -7.6 + (x < 0 ? 5 : 0)], t.dark!, { cell: 9 });
      const world = mesh(b);
      shade?.([{ mesh: world, from: b }], [], {
        lights: later
          ? [{ pos: [1.5, 5.5, 3], half: [1.5, 0.3, 1.5] }, { pos: [-0.5, 5, -11], half: [1.5, 0.3, 1] }]
          : [{ pos: [0.9, 3.3, -7.3], half: [0.15, 0.05, 0.1] }, { pos: [-1.75, 0.5, -0.6], half: [0.05, 0.25, 0.5] }, { pos: [1.7, 1.5, -3.8], half: [0.1, 0.5, 1.6] }],
        reach: 1, aoRays: 14, lightRays: 6,
      });

      // 부스 안의 사람: 마른 뒷모습, 긴 외투, 수화기를 들고 고개를 숙였다
      const p = new MeshBuilder();
      loft(p, [[0.5, 0.15, 0.11], [0.95, 0.115, 0.085], [1.25, 0.15, 0.09], [1.4, 0.14, 0.075], [1.45, 0.045, 0.045]], t.coat!, {}, 9);
      for (const x of [-1, 1]) tube(p, [x * 0.06, 0.55, 0], [x * 0.065, 0.08, 0], 0.05, 0.036, t.dark!);
      tube(p, [-0.15, 1.38, 0], [-0.19, 0.85, -0.02], 0.042, 0.03, t.coat!);
      tube(p, [0.15, 1.38, 0], [0.24, 1.14, -0.08], 0.042, 0.036, t.coat!);
      tube(p, [0.24, 1.14, -0.08], [0.1, 1.5, -0.06], 0.036, 0.028, t.coat!);
      loft(p, [[1.45, 0.045, 0.05, -0.03], [1.52, 0.08, 0.09, -0.045], [1.6, 0.082, 0.095, -0.045], [1.68, 0.045, 0.05, -0.04]], t.hair!, {}, 9);
      const person = mesh(p);

      // 부스가 비고 나면 거기서 반지하 창 앞까지 난 발자국. 창 앞에서 끝난다
      const steps = new MeshBuilder();
      const [from, to] = [[bx, bz + 0.5], [L + 0.55, -0.6]] as const;
      const n = 19;
      for (let i = 0; i <= n; i++) {
        const k = i / n;
        const [x, z] = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
        const turn = Math.atan2(to[0] - from[0], to[1] - from[1]) - (i >= n - 1 ? 1.35 : 0); // 마지막 두 발은 창을 본다
        steps.at(place(x + Math.cos(turn) * (i % 2 ? 0.09 : -0.09), 0.012, z, turn), () =>
          steps.quad([-0.065, 0, -0.17], [0.065, 0, -0.17], [0.065, 0, 0.17], [-0.065, 0, 0.17], t.dark!, { cell: 9 }),
        );
      }
      const prints = mesh(steps);

      const f = new MeshBuilder();
      const r = rng(77);
      for (let i = 0; i < FLAKES; i++) {
        const x = VOLUME.x0 + r() * (VOLUME.x1 - VOLUME.x0);
        const y = r() * VOLUME.y;
        const z = VOLUME.z0 + r() * (VOLUME.z1 - VOLUME.z0) * 0.88;
        const s = 0.011 + r() * 0.012;
        f.quad([x - s, y + s, z], [x + s, y + s, z], [x + s, y - s, z], [x - s, y - s, z], t.sky!, { cell: 9, glow: 1, tint: [0.8, 0.84, 0.95] });
      }
      const flakes = mesh(f);

      const lights: Light[] = [
        { pos: [0.9, 3.3, -7.3], color: [4.6, 2.8, 1.4], radius: 6 },
        { pos: [-1.75, 0.5, -0.6], color: [0.7, 1.0, 3.6], radius: 2 },
        { pos: [1.7, 1.5, -3.8], color: [2.1, 2.6, 2.1], radius: 3.4 },
        { pos: [bx, 1.8, bz + 0.3], color: [0.6, 0.78, 0.9], radius: 1.3 },
        { pos: [1.5, 4.5, 5], color: [0.9, 1.0, 1.4], radius: 7 },
      ];
      if (later) {
        const win = { dark: [0, 0, 0], screen: [0.4, 0.62, 2.1], lamp: [1.3, 0.9, 0.4] } as const;
        const dawn: Light[] = [
          { pos: [1.5, 5.5, 3], color: [0.62, 0.72, 0.95], radius: 9 },
          { pos: [-0.5, 5, -11], color: [0.5, 0.6, 0.85], radius: 7 },
          { pos: [-1.75, 0.5, -0.6], color: win[later.window], radius: 1.6 },
          { pos: [bx, 1.8, bz + 0.3], color: later.booth === "gone" ? [0, 0, 0] : [0.6, 0.78, 0.9], radius: 1.3 },
        ];
        const items = [{ mesh: world }, ...(later.booth === "someone" ? [{ mesh: person, model: place(bx, 0, bz - 0.35) }] : [])];
        return (time) => ({
          scene: { camera: alleyCamera(time), lights: dawn, ambient: [0.36, 0.4, 0.52], fog: { color: [0.2, 0.24, 0.33], near: 4, far: 26 }, ink: INK_NIGHT.n3!, time },
          items,
        });
      }
      const stand = STANDS[night];
      return (time) => {
        const fall = (time * 0.42) % VOLUME.y;
        const sway = Math.sin(time * 0.6) * 0.12;
        const items = [
          { mesh: world },
          { mesh: flakes, model: translation(sway, -fall, 0) },
          { mesh: flakes, model: translation(sway, VOLUME.y - fall, 0) },
        ];
        if (stand) items.push({ mesh: person, model: place(stand[0], -0.08, stand[1], Math.atan2(stand[0] - stand[2], stand[1] - stand[3])) });
        else if (time < BOOTH_EMPTY_SEC) items.push({ mesh: person, model: place(bx, 0, bz - 0.35) });
        else items.push({ mesh: prints });
        return {
          scene: { camera: alleyCamera(time), lights, ambient: [0.22, 0.24, 0.36], fog: { color: [0.035, 0.04, 0.075], near: 5, far: 24 }, ink: INK_NIGHT.n1! - 0.08, time },
          items,
        };
      };
    },
  };
}
