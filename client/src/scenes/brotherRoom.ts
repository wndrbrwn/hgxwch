// "동생 방" 비디오. 텅 빈 방, 책상, 의자, 벽의 포스터 자국, 닫힌 문. 1998년 1월, 형광등 하나.
// 카메라는 문 쪽으로만 걸어 들어가고, 문은 열리지 않는다. 문틈 빛은 마지막에만 희미하게 든다.
import { MeshBuilder, type Atlas, type Camera, type Tile, type V3 } from "../room3d/engine";
import { bake, Occluders } from "../room3d/bake";
import { aged, plaster, wood } from "../room3d/materials";
import { grain } from "./paint";
import { loft, tube } from "./people";
import { cable, rbox } from "./props";
import type { SceneDef } from "./SceneCanvas";

export const ROOM = { w: 1.7, ceil: 2.4, back: -4.4 } as const;
export const DOOR = { x0: 0.5, x1: 1.3, top: 2.0 } as const;

export interface RoomLive {
  camera(t: number): Camera;
  doorLight(): boolean;
  /** 펜선이 덮는 정도 (문에 다가갈수록 짙다) */
  ink(): number;
}

export function brotherRoom(live: RoomLive): SceneDef {
  const T: Record<string, Tile> = {};
  return {
    prepaint(a: Atlas) {
      // 누렇게 바랜 꽃무늬 벽지
      T.paper = a.add(256, 256, aged((c, w, h) => {
        c.save();
        c.scale(4, 4);
        [w, h] = [w / 4, h / 4];
        grain("#8d856c", 0.08, 71)(c, w, h);
        for (let y = 0; y < h; y += 16)
          for (let x = (y / 16) % 2 ? 8 : 0; x < w; x += 16) {
            c.fillStyle = "#7c755d";
            c.fillRect(x + 3, y + 4, 3, 3);
            c.fillRect(x + 2, y + 5, 5, 1);
            c.fillRect(x + 4, y + 7, 1, 4);
          }
        c.restore();
      }, 72, 1));
      T.ghost = a.add(32, 48, grain("#a39b80", 0.05, 73));
      T.floor = a.add(256, 256, aged((c, w, h) => {
        plaster([160, 126, 70], 74, 0.3)(c, w, h); // 노란 장판
        c.scale(4, 4);
        [w, h] = [w / 4, h / 4];
        c.fillStyle = "rgba(60,40,10,.35)";
        for (let y = 0; y < h; y += 21) c.fillRect(0, y, w, 1);
        // 가구가 있던 자국
        c.fillStyle = "rgba(255,240,190,.10)";
        c.fillRect(30, 26, 30, 32);
      }, 74, 0.8));
      T.ceil = a.add(256, 256, aged(plaster([150, 146, 128], 75, 0.7), 76, 1));
      T.door = a.add(48, 96, (c, w, h) => {
        grain("#5c4630", 0.12, 77)(c, w, h);
        c.fillStyle = "#3b2c1c";
        c.fillRect(0, 0, w, 2);
        c.fillRect(0, 0, 2, h);
        c.fillRect(w - 2, 0, 2, h);
        for (const y of [10, 54]) {
          c.fillRect(9, y, w - 18, 1);
          c.fillRect(9, y + 32, w - 18, 1);
          c.fillRect(9, y, 1, 32);
          c.fillRect(w - 10, y, 1, 32);
        }
      });
      T.wood = a.add(256, 256, aged(wood([118, 82, 48], 78), 7, 0.8));
      T.metal = a.add(16, 16, grain("#a8a390", 0.1, 79));
      T.lamp = a.add(16, 16, grain("#fbfff2", 0.02, 80));
      T.dark = a.add(16, 16, grain("#1c1a18", 0.3, 81));
      T.gap = a.add(16, 16, grain("#ffe9b0", 0.04, 82));
    },
    build(mesh) {
      const t = T as Record<string, Tile>;
      const { w: W, ceil: C, back: B } = ROOM;
      const b = new MeshBuilder();
      const Z = 0.8;
      b.quad([-W, 0, B], [W, 0, B], [W, 0, Z], [-W, 0, Z], t.floor!, { size: 1.7, cell: 0.5 });
      b.quad([-W, C, Z], [W, C, Z], [W, C, B], [-W, C, B], t.ceil!, { size: 1.2, cell: 0.5 });
      b.quad([-W, C, Z], [-W, C, B], [-W, 0, B], [-W, 0, Z], t.paper!, { size: 1, cell: 0.4 });
      b.quad([W, C, B], [W, C, Z], [W, 0, Z], [W, 0, B], t.paper!, { size: 1, cell: 0.4 });
      b.quad([-W, C, B], [W, C, B], [W, 0, B], [-W, 0, B], t.paper!, { size: 1, cell: 0.4 });
      for (const [x0, x1, y0, y1] of [[-1.3, -0.8, 1.15, 1.85], [-0.6, -0.2, 1.3, 1.86]] as const)
        b.quad([x0, y1, B + 0.005], [x1, y1, B + 0.005], [x1, y0, B + 0.005], [x0, y0, B + 0.005], t.ghost!);
      b.box([-W, 0, B], [DOOR.x0 - 0.06, 0.08, B + 0.02], t.wood!, { size: 0.6 });
      // 문틀, 문, 손잡이
      b.box([DOOR.x0 - 0.06, 0, B], [DOOR.x0, DOOR.top + 0.06, B + 0.05], t.wood!);
      b.box([DOOR.x1, 0, B], [DOOR.x1 + 0.06, DOOR.top + 0.06, B + 0.05], t.wood!);
      b.box([DOOR.x0, DOOR.top, B], [DOOR.x1, DOOR.top + 0.06, B + 0.05], t.wood!);
      b.quad([DOOR.x0, DOOR.top, B + 0.02], [DOOR.x1, DOOR.top, B + 0.02], [DOOR.x1, 0.025, B + 0.02], [DOOR.x0, 0.025, B + 0.02], t.door!, { cell: 0.4 });
      b.quad([DOOR.x0, 0.025, B + 0.021], [DOOR.x1, 0.025, B + 0.021], [DOOR.x1, 0, B + 0.021], [DOOR.x0, 0, B + 0.021], t.dark!);
      b.box([DOOR.x0 + 0.07, 0.95, B + 0.02], [DOOR.x0 + 0.14, 1.02, B + 0.09], t.metal!);
      // 책상 (왼쪽 벽): 상판, 다리, 가로대, 서랍 셋. 위에는 아무것도 없다
      rbox(b, [-W, 0.7, -2.92], [-0.93, 0.735, -1.58], 0.008, t.wood!, { size: 0.5, cell: 0.4 });
      for (const z of [-2.88, -1.66]) b.box([-1.0, 0, z], [-0.95, 0.7, z + 0.05], t.wood!, { size: 0.4 });
      b.box([-W + 0.02, 0.1, -2.86], [-1.0, 0.7, -2.42], t.wood!, { size: 0.5 });
      for (let k = 0; k < 3; k++) {
        rbox(b, [-1.0, 0.12 + k * 0.19, -2.84], [-0.985, 0.29 + k * 0.19, -2.44], 0.005, t.wood!, { size: 0.5, tint: [1.12, 1.1, 1.05] });
        tube(b, [-0.97, 0.21 + k * 0.19, -2.69], [-0.97, 0.21 + k * 0.19, -2.59], 0.008, 0.008, t.metal!, {}, 5);
      }
      // 의자: 둥근 방석판, 살 등받이
      loft(b, [[0.42, 0.2, 0.2, -2.18, -0.9], [0.445, 0.21, 0.21, -2.18, -0.9], [0.455, 0.19, 0.19, -2.18, -0.9]], t.wood!, {}, 14);
      for (const [x, z] of [[-1.03, -2.31], [-0.77, -2.31], [-1.03, -2.05], [-0.77, -2.05]] as const) tube(b, [x, 0.43, z], [x + (x + 0.9) * 0.25, 0, z + (z + 2.18) * 0.25], 0.017, 0.013, t.wood!, {}, 6);
      for (const z of [-2.33, -2.23, -2.13, -2.03]) tube(b, [-0.735, 0.44, z], [-0.69, 0.88, z], 0.011, 0.009, t.wood!, {}, 5);
      tube(b, [-0.69, 0.88, -2.36], [-0.69, 0.88, -2.0], 0.016, 0.016, t.wood!, {}, 6);
      // 형광등: 갓과 등 하나, 스위치 끈. 하나는 빠져 있다
      rbox(b, [-0.5, C - 0.05, -2.2], [0.5, C, -2.0], 0.01, t.metal!);
      tube(b, [-0.46, C - 0.085, -2.055], [0.46, C - 0.085, -2.055], 0.015, 0.015, t.lamp!, { glow: 1 }, 7);
      for (const x of [-0.47, 0.45]) for (const z of [-2.055, -2.145]) b.box([x, C - 0.11, z - 0.018], [x + 0.02, C - 0.05, z + 0.018], t.metal!);
      tube(b, [0.2, 1.62, -2.1], [0.2, C - 0.05, -2.1], 0.003, 0.003, t.metal!, {}, 4);
      loft(b, [[1.58, 0.007, 0.007, -2.1, 0.2], [1.62, 0.01, 0.01, -2.1, 0.2]], t.metal!, {}, 6);
      // 벽에 남은 것: 못 두 개, 콘센트, 잘린 전선, 걸레받이
      for (const [x, y] of [[-1.05, 1.92], [-0.4, 1.93]] as const) tube(b, [x, y, B], [x, y, B + 0.03], 0.004, 0.006, t.dark!, {}, 4);
      rbox(b, [-W, 0.28, -0.72], [-W + 0.012, 0.36, -0.6], 0.003, t.metal!);
      cable(b, [-W + 0.012, 0.32, -0.66], [-1.25, 0.012, -0.9], -0.03, t.dark!, 0.006);
      for (const s2 of [-1, 1]) b.box([s2 * (W - 0.006) - 0.006, 0, B], [s2 * (W - 0.006) + 0.006, 0.08, Z], t.wood!, { size: 0.6, cell: 0.6 });
      b.box([-W, C - 0.05, B], [W, C, B + 0.03], t.wood!, { size: 0.6, cell: 0.6 });
      bake(b, new Occluders([b]), { lights: [{ pos: [0, C - 0.12, -2.055], half: [0.45, 0.01, 0.02] }], reach: 0.8, aoRays: 24, lightRays: 9 });
      const world = mesh(b);
      const g = new MeshBuilder();
      g.quad([DOOR.x0 + 0.02, 0.025, B + 0.03], [DOOR.x1 - 0.02, 0.025, B + 0.03], [DOOR.x1 - 0.02, 0, B + 0.03], [DOOR.x0 + 0.02, 0, B + 0.03], t.gap!, { glow: 1 });
      const gap = mesh(g);
      return (time) => {
        const lit = live.doorLight();
        const lights = [{ pos: [0, C - 0.35, -2.1] as V3, color: [2.3, 2.4, 1.9] as V3, radius: 2.8 }];
        if (lit) lights.push({ pos: [0.9, 0.05, B + 0.25], color: [0.75, 0.6, 0.32], radius: 0.4 });
        return {
          scene: { camera: live.camera(time), lights, ambient: [0.2, 0.21, 0.2], fog: { color: [0.05, 0.055, 0.05], near: 3, far: 12 }, ink: live.ink(), time },
          items: lit ? [{ mesh: world }, { mesh: gap }] : [{ mesh: world }],
        };
      };
    },
  };
}
