// 집을 나설 때의 현관 (act4 ev_leave_home). 좁은 현관, 신발장, 철문. 신발장 앞에 운동화가 두 켤레 놓여 있다.
// 아무도 그 말을 하지 않는다. 나중에 은하수의 수첩을 보고서야 떠오르라고 처음부터 그 자리에 둔다.
import { MeshBuilder, place, type Atlas, type Light, type Tile } from "../room3d/engine";
import { INK_NIGHT } from "../room3d/ink";
import { aged, concrete, fabric, plaster, plastic, wood } from "../room3d/materials";
import { grain, text } from "./paint";
import { loft, tube } from "./people";
import type { SceneDef } from "./SceneCanvas";

/** 신발 한 짝: 밑창, 갑피, 발목, 끈. 앞이 -z */
function sneaker(b: MeshBuilder, x: number, z: number, yaw: number, upper: Tile, sole: Tile, lace: Tile): void {
  b.at(place(x, 0, z, yaw), () => {
    loft(b, [[0, 0.036, 0.122], [0.02, 0.041, 0.128], [0.028, 0.038, 0.124]], sole, {}, 14);
    loft(b, [[0.026, 0.036, 0.12], [0.05, 0.036, 0.112, 0.004], [0.072, 0.03, 0.078, 0.034], [0.094, 0.027, 0.052, 0.058], [0.096, 0.02, 0.043, 0.058], [0.07, 0.017, 0.038, 0.058]], upper, {}, 14);
    for (let i = 0; i < 4; i++) tube(b, [-0.019, 0.066 + i * 0.007, -0.03 + i * 0.017], [0.019, 0.066 + i * 0.007, -0.03 + i * 0.017], 0.003, 0.003, lace, {}, 4);
  });
}

export function hallway(): SceneDef {
  const T: Record<string, Tile> = {};
  return {
    prepaint(a: Atlas) {
      T.wall = a.add(256, 256, aged(plaster([158, 150, 128], 81, 0.7), 82, 1));
      T.floor = a.add(256, 256, aged((c, w, h) => {
        concrete([118, 112, 104], 83)(c, w, h);
        c.fillStyle = "rgba(30,26,22,.6)";
        for (let k = 0; k < w; k += 64) {
          c.fillRect(k, 0, 2, h);
          c.fillRect(0, k, w, 2);
        }
      }, 84, 1));
      T.vinyl = a.add(256, 256, aged(wood([150, 112, 66], 85, 4), 86, 0.6));
      T.wood = a.add(256, 256, aged(wood([112, 78, 48], 87), 88, 0.8));
      T.iron = a.add(256, 256, aged(plastic([92, 108, 104], 89, 0.4), 90, 1));
      T.metal = a.add(16, 16, grain("#9a9a92", 0.1, 91));
      T.dark = a.add(16, 16, grain("#17171a", 0.3, 92));
      T.white = a.add(32, 32, grain("#d8d4c6", 0.08, 93));
      T.sole = a.add(16, 16, grain("#c9c3b2", 0.1, 94));
      T.shoeA = a.add(64, 64, fabric([52, 62, 92], 95, 0.7));
      T.shoeB = a.add(64, 64, fabric([146, 140, 128], 96, 0.7));
      T.umbrella = a.add(32, 32, fabric([40, 40, 48], 97, 0.6));
      T.lamp = a.add(8, 8, grain("#ffe9b8", 0.03, 98));
      T.bill = a.add(64, 48, (c, w, h) => {
        grain("#e6e0cc", 0.06, 99)(c, w, h);
        text(c, "가스", 4, 2, "#2f4a8a", 16);
        text(c, "검침", 4, 20, "#2f4a8a", 16);
        c.fillStyle = "#a02020";
        c.fillRect(42, 24, 14, 14);
      });
    },
    build(mesh, _atlas, shade) {
      const t = T as Record<string, Tile>;
      const b = new MeshBuilder();
      const [W, H, D] = [0.78, 2.2, -2.1]; // 반폭, 천장, 철문
      const STEP = -0.55; // 방바닥이 끝나고 현관이 한 단 낮아지는 자리
      b.quad([-W, 0, D], [W, 0, D], [W, 0, STEP], [-W, 0, STEP], t.floor!, { size: 0.9, cell: 0.1 });
      b.rbox([-W, 0, STEP], [W, 0.12, 1], 0.01, t.vinyl!, { size: 1, cell: 0.2 });
      b.quad([-W, H, 1], [W, H, 1], [W, H, D], [-W, H, D], t.wall!, { size: 1.2, cell: 0.2 });
      b.quad([-W, H, 1], [-W, H, D], [-W, 0, D], [-W, 0, 1], t.wall!, { size: 1.2, cell: 0.14 });
      b.quad([W, H, D], [W, H, 1], [W, 0, 1], [W, 0, D], t.wall!, { size: 1.2, cell: 0.14 });
      b.quad([-W, H, D], [W, H, D], [W, 0, D], [-W, 0, D], t.wall!, { size: 1.2, cell: 0.14 });
      // 철문: 문틀, 문짝 주름, 우유 투입구, 렌즈, 손잡이, 걸쇠
      b.rbox([-0.47, 0, D], [0.47, 2.04, D + 0.05], 0.01, t.metal!);
      b.rbox([-0.42, 0.02, D + 0.03], [0.42, 1.99, D + 0.07], 0.008, t.iron!, { size: 1, cell: 0.2 });
      for (const y of [0.42, 1.12]) b.rbox([-0.32, y, D + 0.065], [0.32, y + 0.56, D + 0.078], 0.012, t.iron!, { size: 1 });
      b.rbox([-0.13, 0.2, D + 0.065], [0.13, 0.31, D + 0.08], 0.006, t.metal!);
      tube(b, [0, 1.5, D + 0.06], [0, 1.5, D + 0.085], 0.014, 0.012, t.dark!, {}, 10);
      tube(b, [0.34, 1.0, D + 0.06], [0.34, 1.0, D + 0.12], 0.014, 0.014, t.metal!, {}, 8);
      loft(b, [[0.968, 0.02, 0.02, D + 0.135, 0.34], [1.0, 0.032, 0.026, D + 0.135, 0.34], [1.032, 0.02, 0.02, D + 0.135, 0.34]], t.metal!, {}, 12);
      b.rbox([0.27, 1.22, D + 0.065], [0.4, 1.27, D + 0.09], 0.006, t.metal!);
      // 신발장: 문 두 짝, 위에 고지서와 열쇠
      const [x0, x1, z0, z1] = [0.42, W, -1.75, -0.75];
      b.rbox([x0, 0.05, z0], [x1, 0.92, z1], 0.012, t.wood!, { size: 0.8, cell: 0.12 });
      b.rbox([x0 - 0.02, 0.92, z0 - 0.02], [x1, 0.95, z1 + 0.02], 0.008, t.wood!, { size: 0.8 });
      for (const [a, c] of [[z0 + 0.02, -1.26], [-1.24, z1 - 0.02]] as const) {
        b.rbox([x0 - 0.018, 0.09, a], [x0 + 0.002, 0.89, c], 0.006, t.wood!, { size: 0.8, tint: [1.12, 1.08, 1.02] });
        const hz = a === z0 + 0.02 ? c - 0.05 : a + 0.05;
        tube(b, [x0 - 0.032, 0.5, hz], [x0 - 0.032, 0.62, hz], 0.007, 0.007, t.metal!, {}, 6);
      }
      b.quad([0.5, 0.9525, -1.5], [0.66, 0.9525, -1.5], [0.66, 0.9525, -1.37], [0.5, 0.9525, -1.37], t.bill!);
      tube(b, [0.55, 0.956, -1.1], [0.6, 0.956, -1.06], 0.004, 0.003, t.metal!, {}, 5);
      loft(b, [[0.951, 0.014, 0.014, -1.12, 0.54], [0.957, 0.014, 0.014, -1.12, 0.54]], t.metal!, {}, 10);
      // 세워 둔 우산
      tube(b, [-0.66, 0.03, -1.93], [-0.7, 0.72, -2.02], 0.012, 0.04, t.umbrella!, {}, 8);
      tube(b, [-0.7, 0.72, -2.02], [-0.705, 0.86, -2.035], 0.009, 0.009, t.dark!, {}, 6);
      // 운동화 두 켤레. 한 켤레는 가지런하고, 한 켤레는 방금 벗은 것처럼 흐트러져 있다
      for (const x of [-0.05, 0.05]) sneaker(b, 0.2 + x, -0.86, 0, t.shoeB!, t.sole!, t.white!);
      sneaker(b, -0.2, -0.84, 0.16, t.shoeA!, t.sole!, t.white!);
      sneaker(b, -0.085, -0.9, -0.28, t.shoeA!, t.sole!, t.white!);
      // 천장 등
      loft(b, [[H - 0.1, 0.05, 0.05, -1.2], [H - 0.085, 0.09, 0.09, -1.2], [H - 0.03, 0.1, 0.1, -1.2], [H, 0.07, 0.07, -1.2]], t.lamp!, { glow: 1 }, 14);
      const m = mesh(b);
      const lights: Light[] = [
        { pos: [0, H - 0.2, -1.2], color: [3.4, 2.6, 1.6], radius: 2.4 },
        { pos: [-0.2, 1.7, 0.9], color: [0.3, 0.36, 0.5], radius: 1.6 },
      ];
      shade?.([{ mesh: m, from: b }], [], { lights: [{ pos: [0, H - 0.12, -1.2], half: [0.09, 0.02, 0.09] }, { pos: [-0.2, 1.7, 0.9], half: [0.3, 0.3, 0.05] }], reach: 0.4, aoRays: 16 });
      return (time) => ({
        scene: {
          camera: { pos: [-0.12 + Math.sin(time * 0.5) * 0.006, 1.52, 0.5], yaw: -0.12 + Math.sin(time * 0.33) * 0.006, pitch: -0.6, fov: 0.82 },
          lights, ambient: [0.27, 0.27, 0.31], fog: { color: [0.02, 0.02, 0.03], near: 3, far: 9 }, ink: INK_NIGHT.n4! - 0.35, time,
        },
        items: [{ mesh: m }],
      });
    },
  };
}
