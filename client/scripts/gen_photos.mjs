// 별사탕이 올린 사진 두 장 (자료실 사진.jpg). 사람이 찍은 사진이 오기 전까지 쓰는 대체 그림이다 (AI_TELLS.md).
// 실행: node scripts/gen_photos.mjs → public/assets/photos/photo_a2.png, photo_a3.png (320x240)
// - photo_a2 (act2 ev_photo_plus1 note): 부스 4컷. 뒤쪽 흐릿한 사람은 한 칸에만, 아주 작게. 확대해야 보인다.
// - photo_a3 (act3 ev_photo_room note): 얼굴이 렌즈에 눌려 알아볼 수 없다. 그 너머 배경은 게임 속 내 방(반지하 창, 책상).
// - 설명하는 글자를 넣지 않는다. 인물은 실루엣뿐. 확대 영역 좌표는 src/screens/Photo.tsx PHOTO_ZOOM과 맞춘다.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { shoot, withStudio } from "./booth.mjs";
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

/** 별사탕 혼자 찍은 부스 시험 사진 4컷. 회원 모델은 PC방과 같다 */
const CUTS = [
  { back: "#f6c9dc", people: [{ who: "byeolsatang", hands: "peace", x: 0.1, tilt: -0.14, up: 0.1 }] },
  { back: "#cfe6f7", people: [{ who: "byeolsatang", hands: "chin", x: 0.1, tilt: 0.1, up: 0.1 }] },
  { back: "#fbe7a8", people: [{ who: "byeolsatang", hands: "block", x: 0.12, tilt: -0.08, up: 0.1 }] },
  { back: "#dccff4", people: [{ who: "byeolsatang", hands: "album", x: 0.12, up: 0.1 }] },
];

/** 부스 4컷 (2x2). 오른쪽 아래 칸 뒤쪽 커튼 틈에 아주 작고 흐린 사람 */
function a2(cuts) {
  const cells = [
    [16, 12],
    [164, 12],
    [16, 124],
    [164, 124],
  ];
  let s = "";
  cells.forEach(([x, y], i) => {
    const { url, faces } = cuts[i];
    s += `<image href="${url}" x="${x}" y="${y}" width="140" height="104"/>`;
    if (i === 3) {
      // 뒤쪽 아주 작게, 흐리게. 커튼 틈에
      s += `<g filter="url(#far)"><rect x="${x + 103}" y="${y + 14}" width="17" height="50" fill="#4e4856" opacity="0.55"/><ellipse cx="${x + 111}" cy="${y + 26}" rx="2.6" ry="3.7" fill="#3a3238" opacity="0.85"/><rect x="${x + 110}" y="${y + 29}" width="2" height="4" fill="#3a3238" opacity="0.7"/><path d="M${x + 107},${y + 35} L${x + 110},${y + 32.5} L${x + 112},${y + 32.5} L${x + 115},${y + 35} L${x + 114.6},${y + 56} L${x + 107.4},${y + 56} Z" fill="#2c262e" opacity="0.8"/></g>`;
    }
    // 펜 도장: 눈가의 별, 볼의 하트
    const f = faces[0];
    if (i < 2) s += star(x + f.x - f.r * 0.45, y + f.y, f.r * 0.5, "#ffe14d") + star(x + f.x + f.r * 0.45, y + f.y, f.r * 0.5, "#ffe14d");
    s += star(x + 12 + rnd() * 20, y + 12, 5, "#fff") + (i === 3 ? "" : star(x + 120, y + 14 + rnd() * 10, 4, "#fff"));
    s += `<rect x="${x}" y="${y}" width="140" height="104" fill="none" stroke="#ff8cc0" stroke-width="3"/>`;
  });
  return `<rect width="320" height="240" fill="#fdf6fb"/>${s}`;
}

/** 내 방을 방문 쪽에서 찍은 그림. 게임과 같은 엔진·같은 가구(src/room3d)로 그린다. 불은 꺼져 있고 책상 앞에 등이 보인다 */
const myRoom = (tab) =>
  tab.evaluate(async () => {
      const E = await import("/src/room3d/engine.ts");
      const R = await import("/src/room3d/room.ts");
      const T = await import("/src/room3d/textures.ts");
      const font = new FontFace("NeoDunggeunmo", "url(/assets/fonts/neodgm.woff2)");
      document.fonts.add(await font.load());
      const cv = document.createElement("canvas");
      const atlas = new E.Atlas();
      const t = T.paintRoom(atlas);
      const P = await import("/src/scenes/people.ts");
      // 나: 후드 티, 깎을 때를 놓친 머리, 자판 쪽으로 굽은 등
      const look = { shoulder: 0.16, waist: 0.108, tall: 0.98, lean: 0.13, nod: 0.18, tilt: 0, hair: "short", coat: "#59616e", pants: "#2f3d5c", hairColor: "#15120f", hands: "keys" };
      const skin = P.paintPerson(atlas, look, 77);
      const eng = E.createEngine(cv, atlas); // 재질을 다 칠한 뒤에
      const me = new E.MeshBuilder();
      me.at(E.place(0, 0, -0.98), () => P.buildBody(me, look, skin));
      const B = await import("/src/room3d/bake.ts");
      const still = [R.buildShell(t), R.buildFurniture(t), me];
      const occ = new B.Occluders(still);
      for (const b of still) B.bake(b, occ, { lights: R.BAKE_LIGHTS });
      const items = [...still, R.buildLamp(t, false), R.buildCurtain(t, false)].map((b) => ({ mesh: eng.mesh(b) }));
      items.push({ mesh: eng.mesh(R.buildChair(t)), model: R.CHAIR_IN });
      items.push({ mesh: eng.mesh(P.buildHead(look, skin)), model: E.multiply(E.place(0, 0, -0.98), E.translation(...P.neckAt(look))) });
      eng.resize(720, 540);
      eng.draw(
        {
          camera: { pos: [0.95, 1.62, 1.55], yaw: 0.02, pitch: -0.16, fov: 1.0 },
          lights: [
            { pos: R.LAMPS.lamp, color: [0, 0, 0], radius: 1 },
            { pos: R.LAMPS.monitor, color: [0.4, 0.6, 1.9], radius: 1.2 },
            { pos: R.LAMPS.street, color: [3.6, 2, 0.7], radius: 1.6 },
            { pos: R.LAMPS.hall, color: [0, 0, 0], radius: 1 },
            { pos: [0.95, 1.6, 1.5], color: [1.5, 1.5, 1.4], radius: 1.7 }, // 사진기 불빛
          ],
          ambient: [0.16, 0.17, 0.24],
          ink: 0.5,
          fog: { color: [0.015, 0.015, 0.03], near: 3, far: 9 },
          time: 0,
        },
        items,
      );
      return cv.toDataURL("image/png");
  });

/** 렌즈에 눌린 얼굴. 왼쪽 위로 내 방이 보인다 */
function a3(room) {
  return `<image href="${room}" x="0" y="0" width="320" height="240" />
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
const { room, cuts } = await withStudio(browser, root, async (t) => ({
  room: await myRoom(t),
  cuts: await shoot(t, CUTS.map((c) => ({ ...c, w: 140, h: 104, zoom: 0.86, y: 1.075 }))),
}));
const tab = await browser.newPage({ viewport: { width: 320, height: 240 }, deviceScaleFactor: 2 });
for (const [id, body] of [
  ["photo_a2", a2(cuts)],
  ["photo_a3", a3(room)],
]) {
  await tab.setContent(page(body));
  await tab.locator("svg").screenshot({ path: `${out}/${id}.png` });
  console.log(`${out}/${id}.png`);
}
await browser.close();
