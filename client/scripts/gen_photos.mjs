// 별사탕이 올린 사진 두 장 (자료실 사진.jpg). 사람이 찍은 사진이 오기 전까지 쓰는 대체 그림이다 (AI_TELLS.md).
// 실행: node scripts/gen_photos.mjs → public/assets/photos/photo_a2.png, photo_a3.png (320x240)
// - photo_a2 (act2 ev_photo_plus1 note): 부스 4컷. 뒤쪽 흐릿한 사람은 한 칸에만, 아주 작게. 확대해야 보인다.
// - photo_a3 (act3 ev_photo_room note): 얼굴이 렌즈에 눌려 알아볼 수 없다. 그 너머 배경은 게임 속 내 방(반지하 창, 책상).
// - 설명하는 글자를 넣지 않는다. 인물은 실루엣뿐. 확대 영역 좌표는 src/screens/Photo.tsx PHOTO_ZOOM과 맞춘다.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { createServer } from "vite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(root, "public/assets/photos");

let seed = 4;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

function star(cx, cy, r, fill) {
  const p = [];
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    p.push(`${(cx + Math.cos(a) * rr).toFixed(1)},${(cy + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `<polygon points="${p.join(" ")}" fill="${fill}"/>`;
}

function person(cx, hy, r, skin, hair, shirt) {
  return `<ellipse cx="${cx}" cy="${hy + r * 2.4}" rx="${r * 1.9}" ry="${r * 1.3}" fill="${shirt}"/>
  <ellipse cx="${cx}" cy="${hy}" rx="${r}" ry="${r * 1.15}" fill="${skin}"/>
  <path d="M${cx - r * 1.1},${hy + r * 0.2} Q${cx - r * 1.2},${hy - r * 1.4} ${cx},${hy - r * 1.25} Q${cx + r * 1.2},${hy - r * 1.4} ${cx + r * 1.1},${hy + r * 0.2} Q${cx + r * 0.7},${hy - r * 0.6} ${cx},${hy - r * 0.6} Q${cx - r * 0.7},${hy - r * 0.6} ${cx - r * 1.1},${hy + r * 0.2} Z" fill="${hair}"/>`;
}

/** 부스 4컷 (2x2). 오른쪽 아래 칸 뒤쪽 커튼 틈에 아주 작고 흐린 사람 */
function a2() {
  const backs = ["#f6c9dc", "#cfe6f7", "#fbe7a8", "#dccff4"];
  const cells = [
    [16, 12],
    [164, 12],
    [16, 124],
    [164, 124],
  ];
  let s = "";
  cells.forEach(([x, y], i) => {
    s += `<rect x="${x}" y="${y}" width="140" height="104" fill="${backs[i]}"/>`;
    // 부스 커튼 주름
    for (let k = 0; k < 6; k++) s += `<rect x="${x + 6 + k * 23}" y="${y}" width="3" height="104" fill="#000" opacity="0.05"/>`;
    if (i === 3) {
      // 뒤쪽 아주 작게, 흐리게. 커튼 틈에
      s += `<g filter="url(#far)"><rect x="${x + 104}" y="${y + 18}" width="14" height="40" fill="#5b5560" opacity="0.5"/><ellipse cx="${x + 111}" cy="${y + 26}" rx="3.2" ry="3.8" fill="#4a4248" opacity="0.7"/><rect x="${x + 107}" y="${y + 30}" width="8" height="14" fill="#3e383e" opacity="0.6"/></g>`;
    }
    s += `<g filter="url(#soft)">${person(x + 50, y + 48 + (i % 2) * 4, 15, "#e6bfa2", "#2a1d18", "#e8a0c0")}${person(x + 92, y + 52 - (i % 2) * 3, 14, "#ddb092", "#1c1614", "#2f3a58")}</g>`;
    s += star(x + 12 + rnd() * 20, y + 12, 5, "#fff") + star(x + 120, y + 14 + rnd() * 10, 4, "#fff");
    s += `<rect x="${x}" y="${y}" width="140" height="104" fill="none" stroke="#ff8cc0" stroke-width="3"/>`;
  });
  return `<rect width="320" height="240" fill="#fdf6fb"/>${s}`;
}

/** 내 방을 방문 쪽에서 찍은 그림. 게임과 같은 엔진·같은 가구(src/room3d)로 그린다. 불은 꺼져 있고 책상 앞에 등이 보인다 */
async function myRoom(browser) {
  const vite = await createServer({ root, logLevel: "error", server: { port: 5197, strictPort: true } });
  await vite.listen();
  const tab = await browser.newPage({ viewport: { width: 640, height: 480 } });
  try {
    await tab.goto("http://localhost:5197/assets/photos/photo_a2.png");
    return await tab.evaluate(async () => {
      const E = await import("/src/room3d/engine.ts");
      const R = await import("/src/room3d/room.ts");
      const T = await import("/src/room3d/textures.ts");
      const font = new FontFace("NeoDunggeunmo", "url(/assets/fonts/neodgm.woff2)");
      document.fonts.add(await font.load());
      const cv = document.createElement("canvas");
      cv.width = 320;
      cv.height = 240;
      const atlas = new E.Atlas();
      const t = T.paintRoom(atlas);
      const eng = E.createEngine(cv, atlas);
      const me = new E.MeshBuilder();
      const hair = [0.1, 0.09, 0.1];
      const coat = [0.2, 0.22, 0.3];
      me.box([-0.21, 0.5, -1.0], [0.21, 1.0, -0.8], t.cloth, { tint: coat });
      me.box([-0.27, 0.62, -1.12], [-0.19, 0.95, -0.84], t.cloth, { tint: coat });
      me.box([0.19, 0.62, -1.12], [0.27, 0.95, -0.84], t.cloth, { tint: coat });
      me.box([-0.09, 1.06, -1.0], [0.09, 1.3, -0.8], t.cloth, { tint: hair });
      me.box([-0.05, 1.0, -0.95], [0.05, 1.06, -0.85], t.cloth, { tint: [0.5, 0.36, 0.3] });
      const items = [R.buildShell(t), R.buildFurniture(t), R.buildLamp(t, false), R.buildCurtain(t, false), me].map((b) => ({ mesh: eng.mesh(b) }));
      items.push({ mesh: eng.mesh(R.buildChair(t)), model: R.CHAIR_IN });
      eng.resize(320, 240);
      eng.draw(
        {
          camera: { pos: [0.95, 1.62, 1.55], yaw: 0.02, pitch: -0.16, fov: 1.0 },
          lights: [
            { pos: [0, 1.04, -1.15], color: [0.3, 0.42, 1.2], radius: 1.3 },
            { pos: [0.92, 1.45, -1.75], color: [1, 0.56, 0.2], radius: 1.1 },
            { pos: [0.95, 1.6, 1.5], color: [0.95, 0.95, 0.9], radius: 1.7 }, // 사진기 불빛
          ],
          ambient: [0.1, 0.1, 0.15],
          fog: { color: [0.015, 0.015, 0.03], near: 3, far: 9 },
          time: 0,
        },
        items,
      );
      return cv.toDataURL("image/png");
    });
  } finally {
    await tab.close();
    await vite.close();
  }
}

/** 렌즈에 눌린 얼굴. 왼쪽 위로 내 방이 보인다 */
function a3(room) {
  return `<image href="${room}" x="0" y="0" width="320" height="240" style="image-rendering:pixelated"/>
  <!-- 얼굴: 렌즈에 바짝, 알아볼 수 없게 -->
  <g filter="url(#press)">
    <ellipse cx="246" cy="164" rx="104" ry="136" fill="#b88c75"/>
    <ellipse cx="240" cy="150" rx="62" ry="56" fill="#d3a990"/>
    <ellipse cx="250" cy="216" rx="40" ry="10" fill="#875c50"/>
    <ellipse cx="236" cy="36" rx="80" ry="22" fill="#1a1412"/>
  </g>
  <!-- 스티커사진 틀 -->
  <rect x="2" y="2" width="316" height="236" fill="none" stroke="#ff8cc0" stroke-width="4"/>
  ${star(300, 20, 7, "#fff")}${star(286, 34, 4, "#fff")}${star(24, 222, 5, "#fff")}`;
}

const page = (body) => `<!doctype html><html><body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240">
<defs>
  <filter id="soft"><feGaussianBlur stdDeviation="1.2"/></filter>
  <filter id="far"><feGaussianBlur stdDeviation="1.6"/></filter>
  <filter id="press"><feGaussianBlur stdDeviation="14"/></filter>
  <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="1.2" numOctaves="1" seed="9"/><feColorMatrix type="saturate" values="0"/></filter>
</defs>
${body}
<rect width="320" height="240" filter="url(#grain)" opacity="0.1"/>
</svg></body></html>`;

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const room = await myRoom(browser);
const tab = await browser.newPage({ viewport: { width: 320, height: 240 } });
for (const [id, body] of [
  ["photo_a2", a2()],
  ["photo_a3", a3(room)],
]) {
  await tab.setContent(page(body));
  await tab.locator("svg").screenshot({ path: `${out}/${id}.png` });
  console.log(`${out}/${id}.png`);
}
await browser.close();
