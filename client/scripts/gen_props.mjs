// 소품 이미지 5종: 카세트, 플로피디스크, 수첩, 삐삐, 봉투 (docs/tasks.md 에셋 제작).
// 사람이 찍은 사진이 오기 전까지 쓰는 대체 그림이다 (AI_TELLS.md). 실행: node scripts/gen_props.mjs
// - 배경 투명 PNG, 320x240. 스토어 이미지·개발 일지·화면 소품 자리에 쓴다.
// - 글자는 content에 있는 것만: 디스켓 라벨 97.12.21 (act3.yaml). 나머지 손글씨는 알아볼 수 없는 낙서.
// - 삐삐 화면에 번호를 지어 넣지 않는다 (빈 칸 표시만).
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { handDefs, handLine, HANDS, reseed } from "./hand.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(root, "public/assets/props");
const font = `data:font/woff2;base64,${readFileSync(resolve(root, "public/assets/fonts/neodgm.woff2")).toString("base64")}`;

let seed = 1999;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
function scribble(x, y, w, h, color = "#2c2b3a") {
  let d = `M${x},${y}`;
  for (let cx = x; cx < x + w; cx += 3 + rnd() * 3) d += ` L${cx.toFixed(1)},${(y + (rnd() - 0.5) * h).toFixed(1)}`;
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.1" stroke-linejoin="round"/>`;
}
/** 긁힘·때: 작은 밝은 점과 짧은 선 */
function wear(x, y, w, h, n, color = "#fff", op = 0.12) {
  let s = "";
  for (let i = 0; i < n; i++) {
    const px = x + rnd() * w;
    const py = y + rnd() * h;
    s += `<line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${(px + rnd() * 6 - 3).toFixed(1)}" y2="${(py + rnd() * 2 - 1).toFixed(1)}" stroke="${color}" stroke-opacity="${op}"/>`;
  }
  return s;
}

/** label이 있으면 라벨 낙서 대신 손글씨 (방 VHS 화면 카세트 초점: act3 room_vhs_focus '쌤 곡') */
const cassette = (label) => `
<g transform="rotate(-3 160 120)">
  <rect x="50" y="55" width="220" height="136" fill="#151515" stroke="#2b2b2b" stroke-width="2"/>
  <rect x="68" y="66" width="184" height="72" fill="#c8bd98"/>
  <rect x="68" y="66" width="184" height="12" fill="#8c3b2f"/>
  ${label ? handLabel(label) : `${scribble(84, 92, 70, 6)}${scribble(160, 93, 40, 5)}`}
  <rect x="104" y="104" width="112" height="28" fill="#0d0d0d"/>
  <circle cx="126" cy="118" r="10" fill="#2a2a2a"/><circle cx="194" cy="118" r="10" fill="#2a2a2a"/>
  <circle cx="126" cy="118" r="4" fill="#0d0d0d"/><circle cx="194" cy="118" r="4" fill="#0d0d0d"/>
  <rect x="140" y="110" width="40" height="16" fill="#3a2a1c" opacity="0.8"/>
  <polygon points="92,191 228,191 216,165 104,165" fill="#1e1e1e" stroke="#2b2b2b"/>
  <circle cx="58" cy="63" r="2" fill="#444"/><circle cx="262" cy="63" r="2" fill="#444"/><circle cx="58" cy="183" r="2" fill="#444"/><circle cx="262" cy="183" r="2" fill="#444"/>
  ${wear(50, 55, 220, 136, 40)}
</g>`;

function handLabel(text) {
  reseed(222);
  const size = HANDS.tape.size;
  HANDS.tape.size = 24;
  const line = handLine(text, 84, 100, "tape");
  HANDS.tape.size = size;
  return line.svg;
}

const floppy = () => `
<g transform="rotate(4 160 120)">
  <rect x="82" y="38" width="156" height="164" fill="#1b1d22" stroke="#2c2f36" stroke-width="2"/>
  <rect x="122" y="38" width="76" height="52" fill="#9ea2a6"/>
  <rect x="166" y="46" width="18" height="36" fill="#1b1d22"/>
  <rect x="98" y="108" width="124" height="86" fill="#d6d2c4"/>
  ${Array.from({ length: 4 }, (_, i) => `<line x1="104" y1="${138 + i * 14}" x2="216" y2="${138 + i * 14}" stroke="#9aa0b8" stroke-width="0.6"/>`).join("")}
  <text x="112" y="130" font-family="neodgm" font-size="16" fill="#23243a" transform="rotate(-2 112 130)">97.12.21</text>
  <rect x="88" y="186" width="8" height="8" fill="#0e0f12"/>
  ${wear(82, 38, 156, 164, 30)}
</g>`;

const notebook = () => `
<g transform="rotate(-6 160 120)">
  <rect x="104" y="40" width="112" height="164" fill="#3b2a22" stroke="#2a1d17" stroke-width="2"/>
  <rect x="104" y="40" width="10" height="164" fill="#2e211b"/>
  <rect x="198" y="40" width="5" height="164" fill="#191919"/>
  <rect x="216" y="56" width="3" height="134" fill="#d9d3c0"/>
  ${wear(104, 40, 112, 164, 60, "#e8d8b0", 0.15)}
  <rect x="104" y="196" width="112" height="8" fill="#2a1d17"/>
</g>`;

const pager = () => `
<g transform="rotate(2 160 120)">
  <rect x="86" y="74" width="148" height="92" fill="#141414" stroke="#2a2a2a" stroke-width="2"/>
  <rect x="102" y="88" width="94" height="34" fill="#7f8f63"/>
  <rect x="102" y="88" width="94" height="34" fill="#000" opacity="0.15"/>
  <text x="108" y="111" font-family="neodgm" font-size="16" fill="#26301c" opacity="0.8">--------</text>
  <rect x="206" y="90" width="16" height="10" fill="#2e2e2e"/><rect x="206" y="108" width="16" height="10" fill="#2e2e2e"/>
  <rect x="102" y="134" width="28" height="12" fill="#2a2a2a"/><rect x="138" y="134" width="28" height="12" fill="#2a2a2a"/>
  <rect x="226" y="80" width="6" height="74" fill="#0b0b0b"/>
  ${wear(86, 74, 148, 92, 30)}
</g>`;

const envelope = () => `
<g transform="rotate(-3 160 120)">
  <rect x="56" y="70" width="208" height="122" fill="#e4dfcf" stroke="#b8b2a0"/>
  <polygon points="56,70 160,132 264,70" fill="none" stroke="#c2bca9" stroke-width="1.2"/>
  <!-- 위가 뜯겨 있다 -->
  <polyline points="56,70 72,66 86,72 100,65 118,71 134,64 150,70 168,66 184,72 200,65 218,71 236,66 250,72 264,70" fill="none" stroke="#a8a290" stroke-width="1.5"/>
  <rect x="226" y="80" width="26" height="30" fill="none" stroke="#c4bea9" stroke-dasharray="2 2"/>
  ${scribble(96, 150, 90, 5)}${scribble(96, 164, 64, 5)}
  <path d="M70,190 q40,-6 80,0 q40,6 100,-2" fill="none" stroke="#c9c2ac" stroke-width="1"/>
  ${wear(56, 70, 208, 122, 26, "#7a705a", 0.2)}
</g>`;

const page = (svg) => `<!doctype html><html><head><style>
  @font-face { font-family: neodgm; src: url("${font}"); }
  html,body { margin:0; background:transparent; }
  svg { display:block; width:320px; height:240px; }
</style></head><body><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240"><defs>${handDefs()}</defs>${svg}</svg></body></html>`;

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 320, height: 240 } });
for (const [id, svg] of [
  ["cassette", cassette()],
  ["floppy", floppy()],
  ["notebook", notebook()],
  ["pager", pager()],
  ["envelope", envelope()],
  // 목록 끝에 둔다 (앞 소품들의 난수 순서를 바꾸지 않게)
  ["cassette_focus", cassette("쌤 곡")],
]) {
  await tab.setContent(page(svg));
  await tab.evaluate(() => document.fonts.ready);
  await tab.locator("svg").screenshot({ path: `${out}/${id}.png`, omitBackground: true });
  console.log(`${out}/${id}.png`);
}
await browser.close();
