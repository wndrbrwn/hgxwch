// 은하수 수첩의 두 쪽을 손글씨로 굽는다 (public/assets/hand/notebook_*.png). 3D 수첩(scenes/notebook.ts)이 종이에 입힌다.
// 문장은 content/acts/act4.yaml의 text_insert 그대로다. 왼쪽과 모서리 번호는 읽을 수 없는 낙서로 둔다. 실행: node scripts/gen_notebook.mjs
import { chromium } from "@playwright/test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HANDS, handDefs, handLine, reseed } from "./hand.mjs";

const out = resolve(dirname(fileURLToPath(import.meta.url)), "../public/assets/hand");
const W = 512;
const H = 640;
HANDS.eunhasu.size = 50;
let s = 5;
const r = () => ((s = (s * 48271) % 2147483647) / 2147483647);
const scribble = (x, y, w, amp = 7) => {
  let d = `M${x} ${y}`;
  for (let i = x; i < x + w; i += 9) d += ` q4 ${(-amp * (0.4 + r())).toFixed(1)} 9 ${((r() - 0.5) * 4).toFixed(1)}`;
  return `<path d="${d}" fill="none" stroke="#23243f" stroke-width="2.4" stroke-linecap="round"/>`;
};
const paper = `<rect width="${W}" height="${H}" fill="#e6dfc6"/>${Array.from({ length: 11 }, (_, i) => `<rect y="${70 + i * 52}" width="${W}" height="1.5" fill="#a9b4bd"/>`).join("")}`;
const pages = {
  left: () => paper + Array.from({ length: 9 }, (_, i) => scribble(46, 60 + i * 52, 250 + r() * 160)).join("") + `<g transform="translate(26 612) scale(.62)">${scribble(0, 0, 96, 12)}</g>`,
  four: () => paper + scribble(40, 60, 240) + scribble(40, 112, 330) + ["4번. 남. 고3 졸업.", "봉투 뜯어서 손에", "쥐고 있었음.", "모른다고 함.", "현관에 운동화", "두 켤레."].map((t, i) => handLine(t, 34, 206 + i * 52, "eunhasu").svg).join(""),
  reply: () => paper + scribble(40, 60, 240) + scribble(40, 112, 330) + handLine("4번. 삐삐 옴.", 34, 206, "eunhasu").svg + handLine("02:24.", 34, 258, "eunhasu").svg,
};
const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: W, height: H } });
for (const [name, svg] of Object.entries(pages)) {
  reseed(name.length * 97);
  await tab.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${handDefs()}</defs>${svg()}</svg></body>`);
  await tab.locator("svg").screenshot({ path: `${out}/notebook_${name}.png` });
}
await browser.close();
