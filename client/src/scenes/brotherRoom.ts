// "동생 방" 비디오. 텅 빈 방, 책상, 의자, 벽의 포스터 자국, 닫힌 문. 1998년 1월, 형광등 하나.
// 카메라는 문 쪽으로만 걸어 들어가고, 문은 열리지 않는다. 문틈 빛은 마지막에만 희미하게 든다.
import { MeshBuilder, type Atlas, type Camera, type Tile, type V3 } from "../room3d/engine";
import { grain, layers, stains } from "./paint";
import type { SceneDef } from "./SceneCanvas";

export const ROOM = { w: 1.7, ceil: 2.4, back: -4.4 } as const;
export const DOOR = { x0: 0.5, x1: 1.3, top: 2.0 } as const;

export interface RoomLive {
  camera(t: number): Camera;
  doorLight(): boolean;
}

export function brotherRoom(live: RoomLive): SceneDef {
  const T: Record<string, Tile> = {};
  return {
    prepaint(a: Atlas) {
      // 누렇게 바랜 꽃무늬 벽지
      T.paper = a.add(64, 64, (c, w, h) => {
        grain("#8d856c", 0.08, 71)(c, w, h);
        for (let y = 0; y < h; y += 16)
          for (let x = (y / 16) % 2 ? 8 : 0; x < w; x += 16) {
            c.fillStyle = "#7c755d";
            c.fillRect(x + 3, y + 4, 3, 3);
            c.fillRect(x + 2, y + 5, 5, 1);
            c.fillRect(x + 4, y + 7, 1, 4);
          }
        stains(72, 5, "rgba(70,50,20,.12)")(c, w, h);
      });
      T.ghost = a.add(32, 48, grain("#a39b80", 0.05, 73));
      T.floor = a.add(64, 64, (c, w, h) => {
        grain("#8a6c3a", 0.1, 74)(c, w, h); // 노란 장판
        c.fillStyle = "rgba(60,40,10,.35)";
        for (let y = 0; y < h; y += 21) c.fillRect(0, y, w, 1);
        // 가구가 있던 자국
        c.fillStyle = "rgba(255,240,190,.10)";
        c.fillRect(30, 26, 30, 32);
      });
      T.ceil = a.add(32, 32, layers(grain("#77756b", 0.07, 75), stains(76, 3)));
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
      T.wood = a.add(32, 32, grain("#6b4c2c", 0.18, 78));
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
      // 책상 (왼쪽 벽), 밀어 넣은 의자
      b.box([-W, 0.7, -2.9], [-0.95, 0.74, -1.6], t.wood!, { size: 0.5 });
      for (const z of [-2.88, -1.65]) b.box([-1.0, 0, z], [-0.95, 0.7, z + 0.05], t.wood!);
      b.box([-W + 0.02, 0.3, -2.86], [-1.0, 0.68, -2.45], t.wood!, { tint: [0.85, 0.85, 0.85] });
      b.box([-1.12, 0.42, -2.4], [-0.7, 0.46, -1.98], t.wood!);
      b.box([-0.74, 0.46, -2.4], [-0.7, 0.88, -1.98], t.wood!);
      for (const [x, z] of [[-1.1, -2.38], [-0.74, -2.38], [-1.1, -2.02], [-0.74, -2.02]] as const) b.box([x, 0, z], [x + 0.03, 0.42, z + 0.03], t.dark!);
      // 형광등과 스위치 끈
      b.box([-0.45, C - 0.07, -2.2], [0.45, C - 0.01, -2.0], { bottom: t.lamp!, all: t.metal! }, { glow: 1 });
      b.box([0.2, 1.7, -2.1], [0.205, C - 0.07, -2.095], t.metal!);
      const world = mesh(b);
      const g = new MeshBuilder();
      g.quad([DOOR.x0 + 0.02, 0.025, B + 0.03], [DOOR.x1 - 0.02, 0.025, B + 0.03], [DOOR.x1 - 0.02, 0, B + 0.03], [DOOR.x0 + 0.02, 0, B + 0.03], t.gap!, { glow: 1 });
      const gap = mesh(g);
      return (time) => {
        const lit = live.doorLight();
        const lights = [{ pos: [0, C - 0.35, -2.1] as V3, color: [1.6, 1.75, 1.4] as V3, radius: 2.6 }];
        if (lit) lights.push({ pos: [0.9, 0.05, B + 0.25], color: [0.75, 0.6, 0.32], radius: 0.4 });
        return {
          scene: { camera: live.camera(time), lights, ambient: [0.2, 0.21, 0.2], fog: { color: [0.05, 0.055, 0.05], near: 3, far: 12 }, time },
          items: lit ? [{ mesh: world }, { mesh: gap }] : [{ mesh: world }],
        };
      };
    },
  };
}
