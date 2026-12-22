// 책상 위에 편 은하수의 수첩. 모니터 빛을 받는다. 글씨는 scripts/gen_notebook.mjs가 구운 것이다.
import { MeshBuilder, rng, type Atlas, type Camera, type Light, type Paint, type Tile } from "../room3d/engine";
import { INK_NIGHT } from "../room3d/ink";
import { aged, fabric, plastic, wood } from "../room3d/materials";
import { grain, text } from "./paint";
import { tube } from "./people";
import { ashtray, keyboard, mouse, type PropTiles } from "./props";
import { sceneImage, type SceneDef } from "./SceneCanvas";

const DIR = "/assets/hand";
/** 정지 화면 id → 오른쪽 쪽 그림. reply는 엔딩 D 뒤에만 */
export const NOTEBOOKS: Readonly<Record<string, string>> = { notebook_page: `${DIR}/notebook_four.png`, notebook_reply: `${DIR}/notebook_reply.png` };
const LEFT = `${DIR}/notebook_left.png`;
/** 내 규칙 노트. 모눈종이에 번호와 줄 그은 자국뿐이라 무엇을 적었는지는 읽을 수 없다 */
export const RULE_NOTE = "rule_note_desk";
const rules = (from: number): Paint => (c, w, h) => {
  grain("#eadfb6", 0.04, from)(c, w, h);
  c.fillStyle = "#cdbf8e";
  for (let k = 0; k < h; k += 26) c.fillRect(0, k, w, 1);
  for (let k = 0; k < w; k += 26) c.fillRect(k, 0, 1, h);
  const r = rng(from * 31);
  for (let i = 0; i < 6; i++) {
    const y = 48 + i * 98;
    c.strokeStyle = "#22304a";
    text(c, `${from + i}.`, 30, y - 14, "#22304a", 32);
    for (let l = 0; l < 2; l++) {
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(100, y + l * 34);
      const end = 260 + r() * 190;
      for (let x = 100; x < end; x += 9) c.lineTo(x, y + l * 34 + (r() - 0.5) * 13);
      c.stroke();
    }
    if (r() < 0.45) {
      c.strokeStyle = "#a8281c";
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(94, y + 6);
      c.lineTo(440, y + 12 + r() * 18);
      c.stroke();
    }
  }
};

const FAR_VIEW: Camera = { pos: [0.045, 1.08, -0.2], yaw: 0, pitch: -1.06, fov: 0.62 };
/** 모서리를 들여다볼 때 (왼쪽 쪽 아래) */
const CORNER_VIEW: Camera = { pos: [-0.12, 0.86, -0.27], yaw: 0.04, pitch: -1.2, fov: 0.62 };

export function notebook(id: string, corner: () => boolean): SceneDef {
  const T: Record<string, Tile> = {};
  const mine = id === RULE_NOTE;
  const right = NOTEBOOKS[id] ?? NOTEBOOKS.notebook_page!;
  return {
    images: mine ? [] : [LEFT, right],
    prepaint(a: Atlas) {
      const page = (src: string) => a.add(512, 640, (c, w, h) => {
        grain("#e6dfc6", 0.04, 5)(c, w, h);
        const img = sceneImage(src);
        if (img) c.drawImage(img, 0, 0, w, h);
      });
      T.left = mine ? a.add(512, 640, rules(1)) : page(LEFT);
      T.right = mine ? a.add(512, 640, rules(7)) : page(right);
      T.wood = a.add(256, 256, aged(wood([132, 106, 74], 46), 8, 0.8));
      T.plastic = a.add(128, 128, aged(plastic([186, 176, 148], 47, 0.8), 4, 0.6));
      T.cloth = a.add(64, 64, fabric([42, 58, 92], 72, 0.8));
      T.sleeve = a.add(64, 64, fabric(mine ? [78, 60, 52] : [92, 90, 102], 73, 0.8)); // 내 손이면 내 잠바 소매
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
      const [z0, z1] = [-0.52, -0.3];
      // 종이는 가운데(철한 곳)에서 부풀었다가 바깥으로 눕는다
      const lift = (k: number) => Y + 0.006 + 0.014 * Math.sin(Math.min(1, k * 1.25) * Math.PI) * (1 - k * 0.55);
      b.rbox([-0.186, Y, z0 - 0.006], [0.186, Y + 0.004, z1 + 0.006], 0.002, t.dark!);
      b.sheet(12, 4, (s, v) => [-0.178 * (1 - s), lift(1 - s), z0 + (z1 - z0) * v], t.left!);
      b.sheet(12, 4, (s, v) => [0.178 * s, lift(s), z0 + (z1 - z0) * v], t.right!);
      for (let i = 0; i < 9; i++) tube(b, [-0.006, Y + 0.008, z0 + 0.018 + i * 0.023], [0.006, Y + 0.008, z0 + 0.018 + i * 0.023], 0.0035, 0.0035, t.metal!, {}, 6);
      // 볼펜, 쪽 끝을 누르고 있는 손
      tube(b, [0.215, Y + 0.006, -0.46], [0.27, Y + 0.006, -0.33], 0.0045, 0.0045, t.dark!, {}, 7);
      tube(b, [0.42, Y + 0.05, 0.08], [0.262, Y + 0.03, -0.2], 0.04, 0.027, t.sleeve!, {}, 9);
      tube(b, [0.262, Y + 0.03, -0.2], [0.216, Y + 0.022, -0.27], 0.024, 0.027, t.skin!, {}, 9);
      for (let i = 0; i < 4; i++) {
        const x = 0.236 - i * 0.0135;
        tube(b, [x, Y + 0.026, -0.272 - i * 0.002], [x - 0.018, Y + 0.03, -0.306 - i * 0.004], 0.0085, 0.0078, t.skin!, {}, 7);
        tube(b, [x - 0.018, Y + 0.03, -0.306 - i * 0.004], [x - 0.036, Y + 0.016, -0.336 - i * 0.005], 0.0078, 0.006, t.skin!, {}, 7);
      }
      tube(b, [0.21, Y + 0.022, -0.255], [0.168, Y + 0.018, -0.286], 0.0095, 0.007, t.skin!, {}, 7);
      keyboard(b, P, -0.12, -0.72);
      mouse(b, P);
      ashtray(b, P, -0.42, -0.5);
      const m = mesh(b);
      const lights: Light[] = [
        { pos: [-0.35, 1.25, -0.95], color: [0.55, 0.75, 1.7], radius: 0.75 },
        { pos: [0.7, 2.1, -0.1], color: [1.5, 1.65, 1.4], radius: 1.7 },
      ];
      shade?.([{ mesh: m, from: b }], [], { lights: [{ pos: [-0.35, 1.25, -0.95], half: [0.12, 0.1, 0.02] }, { pos: [0.7, 2.1, -0.1], half: [0.5, 0.01, 0.05] }], reach: 0.12, aoRays: 14 });
      let k = 0;
      return (time, dt) => {
        k += Math.max(-dt * 0.5, Math.min(dt * 0.5, (corner() ? 1 : 0) - k)); // 두 초에 걸쳐 몸을 기울인다
        const e = k * k * (3 - 2 * k);
        const mix = (a: number, c: number) => a + (c - a) * e;
        return {
          scene: {
            camera: {
              pos: [mix(FAR_VIEW.pos[0], CORNER_VIEW.pos[0]) + Math.sin(time * 0.5) * 0.002, mix(FAR_VIEW.pos[1], CORNER_VIEW.pos[1]), mix(FAR_VIEW.pos[2], CORNER_VIEW.pos[2])],
              yaw: mix(FAR_VIEW.yaw, CORNER_VIEW.yaw), pitch: mix(FAR_VIEW.pitch, CORNER_VIEW.pitch) + Math.sin(time * 0.6) * 0.003, fov: mix(FAR_VIEW.fov, CORNER_VIEW.fov),
            },
            lights, ambient: [0.2, 0.21, 0.24], fog: { color: [0.02, 0.02, 0.03], near: 3, far: 9 }, ink: INK_NIGHT.n4! - 0.35, time,
          },
          items: [{ mesh: m }],
        };
      };
    },
  };
}
