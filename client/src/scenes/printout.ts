// 0000이 내민 프린터 용지 (4막 ev_tally_paper). 양옆에 구멍이 뚫린 연속 용지를 두 번 접었다가 편 것이다.
// 대화명 아래에 숫자 하나만 찍혀 있다. 무엇을 지웠는지는 어디에도 없다.
import { MeshBuilder, type Atlas, type Camera, type Light, type Tile } from "../room3d/engine";
import { INK_NIGHT } from "../room3d/ink";
import { aged, fabric, plastic, wood } from "../room3d/materials";
import { grain, text } from "./paint";
import { tube } from "./people";
import { ashtray, keyboard, mouse, type PropTiles } from "./props";
import type { SceneDef } from "./SceneCanvas";

/** 정지 화면 id: tally_paper:<수>:<대화명>. 서버가 채워 보낸다 */
export function parsePrintout(id: string): { count: string; handle: string } | null {
  const m = /^tally_paper:(\d+):(.*)$/su.exec(id);
  return m ? { count: m[1]!, handle: m[2]! } : null;
}

const W = 512;
const H = 576;
const EDGE = 44; // 구멍이 뚫린 가장자리
const VIEW: Camera = { pos: [0.05, 1.2, -0.13], yaw: 0, pitch: -1.02, fov: 0.62 };

/** 폭에 맞는 가장 큰 글자 (16px의 정수배) */
function fit(c: CanvasRenderingContext2D, s: string, max: number, from: number): number {
  for (let px = from; px > 16; px -= 16) {
    text(c, "", 0, 0, "#000", px);
    if (c.measureText(s).width <= max) return px;
  }
  return 16;
}

function paintPaper(c: CanvasRenderingContext2D, w: number, h: number, count: string, handle: string): void {
  grain("#e4e2d4", 0.04, 91)(c, w, h);
  // 옅은 초록 띠
  c.fillStyle = "rgba(120,168,128,.26)";
  for (let y = 48; y < h; y += 96) c.fillRect(EDGE, y, w - EDGE * 2, 48);
  const name = fit(c, handle, w - EDGE * 2 - 40, 64);
  const num = fit(c, count, w - EDGE * 2 - 40, 192);
  text(c, handle, w / 2, 96, "#34363f", name, "center");
  text(c, count, w / 2, 216, "#34363f", num, "center");
  // 도트 프린터: 핀 사이가 비고, 리본이 닳아 흐린 줄이 있다
  c.fillStyle = "rgba(228,226,212,.5)";
  for (let y = 0; y < h; y += 4) c.fillRect(EDGE, y, w - EDGE * 2, 1);
  c.fillStyle = "rgba(228,226,212,.42)";
  for (const y of [124, 262, 330]) c.fillRect(EDGE, y, w - EDGE * 2, 6);
  for (const x of [EDGE, w - EDGE]) {
    c.fillStyle = "#a9a797";
    for (let y = 0; y < h; y += 10) c.fillRect(x, y, 2, 5); // 뜯는 선
    c.fillStyle = "#2a2620";
    const cx = x === EDGE ? EDGE / 2 : w - EDGE / 2;
    for (let y = 24; y < h; y += 48) {
      c.beginPath();
      c.arc(cx, y, 8, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.fillStyle = "rgba(60,56,44,.4)";
  for (const k of [1 / 3, 2 / 3]) c.fillRect(0, Math.round(h * k) - 1, w, 3); // 접힌 자국
}

export function printout(count: string, handle: string): SceneDef {
  const T: Record<string, Tile> = {};
  return {
    prepaint(a: Atlas) {
      T.paper = a.add(W, H, (c, w, h) => paintPaper(c, w, h, count, handle));
      T.wood = a.add(256, 256, aged(wood([112, 84, 58], 46), 8, 0.8));
      T.plastic = a.add(128, 128, aged(plastic([186, 176, 148], 47, 0.8), 4, 0.6));
      T.cloth = a.add(64, 64, fabric([42, 58, 92], 72, 0.8));
      T.sleeve = a.add(64, 64, fabric([38, 58, 108], 73, 0.8)); // 은행 점퍼
      T.dark = a.add(16, 16, grain("#17171a", 0.3, 48));
      T.metal = a.add(16, 16, grain("#8c8f92", 0.12, 70));
      T.white = a.add(16, 16, grain("#e6e0cf", 0.05, 63));
      T.skin = a.add(16, 16, grain("#cfa283", 0.05, 66));
      T.keys = a.add(48, 16, (c, w, h) => {
        grain("#958d78", 0.06, 52)(c, w, h);
        c.fillStyle = "#cdc6b0";
        for (let y = 2; y < h - 2; y += 3) for (let x = 2; x < w - 2; x += 3) c.fillRect(x, y, 2, 2);
      });
    },
    build(mesh, _atlas, shade) {
      const t = T as Record<string, Tile>;
      const P: PropTiles = { plastic: t.plastic!, dark: t.dark!, metal: t.metal!, wood: t.wood!, cloth: t.cloth!, keys: t.keys!, red: t.dark!, white: t.white!, led: t.white! };
      const b = new MeshBuilder();
      const Y = 0.73;
      b.rbox([-1, Y - 0.035, -1.1], [1, Y, 0.1], 0.008, t.wood!, { size: 0.8, cell: 0.06 });
      const [x0, x1, z0, z1] = [-0.135, 0.135, -0.545, -0.24];
      // 접힌 데가 솟아 있다
      const rise = (v: number) => Y + 0.004 + 0.026 * (1 - Math.abs(((v * 3 + 1) % 2) - 1)) * (v < 1 / 3 ? 1 : 0.7);
      b.sheet(2, 18, (s, v) => [x0 + (x1 - x0) * s, rise(v), z0 + (z1 - z0) * v], t.paper!);
      // 오른쪽에서 종이를 밀어 주는 손
      const g = 0.02; // 손끝이 구멍 난 가장자리만 누른다
      tube(b, [0.46, Y + 0.05, -0.56], [0.262 - g, Y + 0.034, -0.45], 0.042, 0.028, t.sleeve!, {}, 9);
      tube(b, [0.262 - g, Y + 0.034, -0.45], [0.205 - g, Y + 0.03, -0.41], 0.024, 0.027, t.skin!, {}, 9);
      for (let i = 0; i < 4; i++) {
        const z = -0.434 + i * 0.0145;
        tube(b, [0.198 - g, Y + 0.033, z], [0.165 - g, Y + 0.038, z + 0.004], 0.0085, 0.0078, t.skin!, {}, 7);
        tube(b, [0.165 - g, Y + 0.038, z + 0.004], [0.139 - g, Y + 0.023, z + 0.007], 0.0078, 0.006, t.skin!, {}, 7);
      }
      keyboard(b, P, -0.12, -0.72);
      mouse(b, P);
      ashtray(b, P, -0.42, -0.5);
      const m = mesh(b);
      const lights: Light[] = [
        { pos: [-0.35, 1.25, -0.95], color: [0.55, 0.75, 1.7], radius: 0.75 },
        { pos: [0.5, 2.1, -0.1], color: [1.6, 1.7, 1.45], radius: 1.8 },
      ];
      shade?.([{ mesh: m, from: b }], [], { lights: [{ pos: [-0.35, 1.25, -0.95], half: [0.12, 0.1, 0.02] }, { pos: [0.5, 2.1, -0.1], half: [0.5, 0.01, 0.05] }], reach: 0.12, aoRays: 14 });
      return (time) => ({
        scene: {
          camera: { ...VIEW, pos: [VIEW.pos[0] + Math.sin(time * 0.5) * 0.002, VIEW.pos[1], VIEW.pos[2]], pitch: VIEW.pitch + Math.sin(time * 0.6) * 0.003 },
          lights, ambient: [0.22, 0.23, 0.25], fog: { color: [0.02, 0.02, 0.03], near: 3, far: 9 }, ink: INK_NIGHT.n4! - 0.35, time,
        },
        items: [{ mesh: m }],
      });
    },
  };
}
