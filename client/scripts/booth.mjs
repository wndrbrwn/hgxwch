// 스티커사진 부스. 게임과 같은 회원 모델(src/scenes/people.ts)을 앞에 세우고 플래시를 터뜨려 찍는다.
// gen_photos.mjs, gen_sticker16.mjs가 같이 쓴다. 눈코입은 모델에도 없다: 손·앨범·앞머리·꾸미기 도장이 가린다 (style-guide 2.1).
import { createServer } from "vite";

/** vite를 띄워 src/ 모듈을 불러올 수 있는 탭을 fn에 넘긴다 */
export async function withStudio(browser, root, fn) {
  const vite = await createServer({ root, configFile: false, logLevel: "error", server: { port: 5197, strictPort: true } });
  await vite.listen();
  const tab = await browser.newPage();
  try {
    await tab.goto("http://localhost:5197/assets/photos/photo_a2.png");
    return await fn(tab);
  } finally {
    await tab.close();
    await vite.close();
  }
}

/**
 * cells: { w, h, back, people: [{ who, hands?, x?, z?, yaw?, turn?, nod?, tilt?, up? }], zoom?, y? }[] → { url, faces: [{ x, y, r }] }[]  (faces: 그림 안 얼굴 가운데와 반지름 px. 꾸미기 도장 자리)
 * who는 MEMBERS 이름이나 "chulgeun". turn은 고개(0이 정면, +는 왼쪽), up은 발돋움(m)
 */
export const shoot = (tab, cells) =>
  tab.evaluate(async (list) => {
    const E = await import("/src/room3d/engine.ts");
    const P = await import("/src/scenes/people.ts");
    const font = new FontFace("NeoDunggeunmo", "url(/assets/fonts/neodgm.woff2)");
    document.fonts.add(await font.load());
    const urls = [];
    for (const cell of list) {
      const cv = document.createElement("canvas");
      const atlas = new E.Atlas();
      const back = atlas.add(64, 64, (c, w, h) => {
        c.fillStyle = cell.back;
        c.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x += 8) {
          c.fillStyle = x % 16 ? "rgba(255,255,255,.28)" : "rgba(0,0,0,.07)";
          c.fillRect(x, 0, 3, h);
        }
      });
      const wall = new E.MeshBuilder().quad([1.6, 2.2, 0.62], [-1.6, 2.2, 0.62], [-1.6, 0, 0.62], [1.6, 0, 0.62], back, { glow: 0.8, size: 0.9 });
      const jobs = [{ b: wall }];
      const heads = [];
      cell.people.forEach((p, i) => {
        const look = { ...(p.who === "chulgeun" ? P.CHULGEUN : P.MEMBERS[p.who]), hands: p.hands ?? "down", lean: 0.03, nod: p.nod ?? 0, tilt: p.tilt ?? 0 };
        const skin = P.paintPerson(atlas, look, 900 + i * 17 + p.who.length);
        const body = new E.MeshBuilder();
        P.buildBody(body, look, skin);
        const root = E.place(p.x ?? 0, p.up ?? 0, p.z ?? 0, p.yaw ?? 0);
        jobs.push({ b: body, m: root });
        const head = E.multiply(E.translation(...P.neckAt(look)), E.multiply(E.rotationY(p.turn ?? 0), E.multiply(E.rotationZ(look.tilt), E.rotationX(-look.nod))));
        jobs.push({ b: P.buildHead(look, skin, true), m: E.multiply(root, head) });
        heads.push(E.multiply(root, head));
      });
      const eng = E.createEngine(cv, atlas);
      cv.width = cell.w;
      cv.height = cell.h;
      const gl = cv.getContext("webgl");
      gl.viewport(0, 0, cell.w, cell.h);
      const y = cell.y ?? 1.06;
      const camera = { pos: [0, y, -(cell.zoom ?? 1.05)], yaw: Math.PI, pitch: 0, fov: 0.72 };
      const vp = E.viewProjection(camera, cell.w / cell.h);
      eng.draw(
        {
          camera,
          lights: [
            { pos: [0.12, y + 0.25, -1.1], color: [1.95, 1.85, 1.75], radius: 1.5 }, // 플래시
            { pos: [-0.9, 1.9, -0.4], color: [0.35, 0.3, 0.4], radius: 1.2 },
          ],
          ambient: [0.42, 0.4, 0.42],
          fog: { color: [1, 1, 1], near: 30, far: 40 },
          time: 0,
        },
        jobs.map((j) => ({ mesh: eng.mesh(j.b), model: j.m })),
      );
      const px = (m, p) => {
        const q = E.apply(m, p);
        const w = vp[3] * q[0] + vp[7] * q[1] + vp[11] * q[2] + vp[15];
        const c = E.apply(vp, q);
        return [((c[0] / w + 1) / 2) * cell.w, ((1 - c[1] / w) / 2) * cell.h];
      };
      const faces = heads.map((m) => {
        const [x, y] = px(m, [0, 0.145, -0.085]);
        const [ex, ey] = px(m, [0.07, 0.145, -0.03]);
        return { x, y, r: Math.hypot(ex - x, ey - y) };
      });
      urls.push({ url: cv.toDataURL("image/png"), faces });
    }
    return urls;
  }, cells);
