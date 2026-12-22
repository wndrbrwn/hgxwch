// 스토어 대표 이미지: 스티커사진 16칸 (style-guide 1.2, 2.x "15칸은 회원들의 평범한 사진이고, 한 칸만 렌즈에 눌린 얼굴").
// 사람이 찍은 사진이 오기 전까지 쓰는 대체 그림이다 (AI_TELLS.md). 실행: node scripts/gen_sticker16.mjs
// - 인물은 게임 속 회원 모델을 부스에 세워 찍는다 (scripts/booth.mjs). 눈코입은 없고 도장·손·앨범이 가린다. 펜글씨는 한두 낱말만.
// - 크기 630x500 (스토어 표지 비율). 결과: public/assets/logo/store_sticker16.png, 16칸 낱장 sticker16_sheet.png (타이틀)
import { chromium } from "@playwright/test";
import { shoot, withStudio } from "./booth.mjs";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(root, "public/assets/logo/store_sticker16.png");
const sheetOut = resolve(root, "public/assets/logo/sticker16_sheet.png");
const font = `data:font/woff2;base64,${readFileSync(resolve(root, "public/assets/fonts/neodgm.woff2")).toString("base64")}`;

let seed = 1231;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const W = 630;
const H = 500;
const CELL = 104;
const GAP = 6;
const GX = 24;
const GY = 44;
/** 렌즈에 눌린 칸 (0부터, 행 우선). 구석이 아닌 자리 */
const PRESSED = 9;

const BACKS = ["#f4c6d7", "#c9e3f6", "#fbe6a2", "#d9cdf3", "#c8efd9", "#f7d3b8"];
const FRAMES = ["#ff7eb6", "#7ec8ff", "#c0c0c8", "#b58cff", "#ffd34d"];

function star(cx, cy, r, fill) {
  const p = [];
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    p.push(`${(cx + Math.cos(a) * rr).toFixed(1)},${(cy + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `<polygon points="${p.join(" ")}" fill="${fill}"/>`;
}
const heart = (x, y, s, fill) =>
  `<path d="M${x},${y + s} L${x - s},${y} A${s * 0.52},${s * 0.52} 0 0 1 ${x},${y - s * 0.35} A${s * 0.52},${s * 0.52} 0 0 1 ${x + s},${y} Z" fill="${fill}"/>`;

/** 15칸의 사람들. 회원 모델은 4막 PC방과 같다 (src/scenes/people.ts). 눈은 도장·손·앨범·앞머리가 가린다 */
const SHOTS = [
  { people: [{ who: "byeolsatang", hands: "peace", x: 0.14, tilt: 0.16, up: 0.08 }, { who: "eunhasu", x: -0.15, z: 0.04, tilt: 0.1, turn: 0.5 }], eyes: ["heart", "none"], say: "단짝" },
  { people: [{ who: "sysop", x: 0, nod: 0.35 }], eyes: ["glasses"], say: "00" },
  { people: [{ who: "britpop", hands: "peace", x: 0, tilt: -0.14, turn: -0.25 }], eyes: ["none"], say: "Hi." },
  { people: [{ who: "byeolsatang", hands: "chin", x: 0, up: 0.1 }], eyes: ["star"], say: "방가^^" },
  { people: [{ who: "chulgeun", x: 0 }], eyes: ["flash"], say: "" },
  { people: [{ who: "byeolsatang", hands: "album", x: 0.15, up: 0.1 }, { who: "sysop", x: -0.15, z: 0.05, turn: -0.5 }], eyes: ["none", "glasses"], say: "앨범" },
  { people: [{ who: "dawn3am", x: 0, nod: 0.5 }], eyes: ["none"], say: "" },
  { people: [{ who: "britpop", x: 0.24, tilt: 0.12 }, { who: "byeolsatang", hands: "peace", x: 0, z: -0.12, up: 0.06 }, { who: "sysop", x: -0.25, tilt: -0.1 }], eyes: ["heart", "star", "glasses"], say: "번개", zoom: 1.3 },
  { people: [{ who: "eunhasu", x: 0, turn: 0.95 }], eyes: ["none"], say: "" },
  null, // 렌즈에 눌린 칸
  { people: [{ who: "britpop", hands: "block", x: 0.02, tilt: 0.1 }], eyes: ["none"], say: "" },
  { people: [{ who: "byeolsatang", hands: "peace", x: 0.02, tilt: -0.2, up: 0.1 }], eyes: ["cat"], say: "야옹" },
  { people: [{ who: "chulgeun", x: 0.17, z: 0.05 }, { who: "byeolsatang", hands: "peace", x: -0.14, up: 0.06, tilt: 0.14 }], eyes: ["flash", "heart"], say: "아저씨" },
  { people: [{ who: "sysop", hands: "block", x: 0, nod: 0.1 }], eyes: ["none"], say: "NO" },
  { people: [{ who: "dawn3am", x: -0.17, turn: 0.35, nod: 0.25 }, { who: "britpop", hands: "peace", x: 0.17, z: -0.05, tilt: 0.12 }], eyes: ["none", "star"], say: "" },
  { people: [{ who: "byeolsatang", hands: "album", x: 0.14, up: 0.08 }, { who: "eunhasu", hands: "peace", x: -0.15, turn: 0.4 }], eyes: ["none", "heart"], say: "99" },
];

/** 눈가에 찍는 도장. 부스 꾸미기 펜으로 다들 이렇게 찍었다 */
function stamp(kind, f, x, y) {
  const cx = x + f.x;
  const cy = y + f.y;
  const r = f.r;
  const two = (fn) => fn(cx - r * 0.45) + fn(cx + r * 0.45);
  switch (kind) {
    case "heart": return two((ex) => heart(ex, cy, r * 0.5, "#ff4f97"));
    case "star": return two((ex) => star(ex, cy, r * 0.52, "#ffe14d"));
    case "glasses": return two((ex) => `<circle cx="${ex}" cy="${cy}" r="${r * 0.4}" fill="#fff" stroke="#1a1a1a" stroke-width="1.6"/>`) + `<rect x="${cx - r * 0.1}" y="${cy - 1}" width="${r * 0.2}" height="1.6" fill="#1a1a1a"/>`;
    case "cat": {
      const w = (sx) => [-0.18, 0.08, 0.34].map((dy) => `<line x1="${cx + sx * r * 0.5}" y1="${cy + r * (0.55 + dy * 0.6)}" x2="${cx + sx * r * 1.35}" y2="${cy + r * (0.45 + dy * 1.5)}" stroke="#ff4f97" stroke-width="1.4"/>`).join("");
      return two((ex) => star(ex, cy, r * 0.42, "#fff")) + w(-1) + w(1) + `<circle cx="${cx}" cy="${cy + r * 0.5}" r="${r * 0.13}" fill="#ff4f97"/>`;
    }
    case "flash": return `<ellipse cx="${cx}" cy="${cy}" rx="${r * 1.0}" ry="${r * 0.7}" fill="#fff" opacity="0.92" filter="url(#glow)"/>`;
    default: return "";
  }
}

/** 평범한 칸: 부스에서 찍은 그림 + 도장 + 펜글씨 */
function normal(x, y, i) {
  const s = SHOTS[i];
  const p = shots[i];
  let deco = s.eyes.map((k, n) => stamp(k, p.faces[n], x, y)).join("");
  for (let k = 0; k < 4; k++) {
    // 얼굴을 피해 위쪽 구석과 아래에만 뿌린다
    const dx = x + (k % 2 ? CELL - 8 - rnd() * 14 : 8 + rnd() * 14);
    const dy = y + (k < 2 ? 8 + rnd() * 10 : CELL - 10 - rnd() * 12);
    deco += rnd() < 0.5 ? star(dx, dy, 3 + rnd() * 3, pick(["#fff", "#ffe14d"])) : heart(dx, dy, 3 + rnd() * 2, pick(["#ff5fa2", "#fff"]));
  }
  if (s.say) {
    const tx = x + CELL / 2;
    const ty = y + CELL - 7;
    deco += `<text x="${tx}" y="${ty}" text-anchor="middle" transform="rotate(${(-6 + rnd() * 12).toFixed(1)} ${tx} ${ty})" font-family="neodgm" font-size="16" fill="${pick(["#ff4f97", "#3a6bff", "#8a3ff0"])}" stroke="#fff" stroke-width="3" paint-order="stroke">${s.say}</text>`;
  }
  return `<g clip-path="url(#c${i})"><image href="${p.url}" x="${x}" y="${y}" width="${CELL}" height="${CELL}"/>${deco}</g>`;
}

/** 렌즈에 눌린 칸: 얼굴이 렌즈에 바짝 닿아 알아볼 수 없다. 꾸밈 없음, 가장자리로 어두운 방이 조금 보인다 */
function pressed(x, y, i) {
  const cx = x + CELL / 2 + 3;
  const cy = y + CELL / 2 + 6;
  return `<g>
    <rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" fill="#141418"/>
    <rect x="${x + 4}" y="${y + 6}" width="18" height="12" fill="#2a2e36"/>
    <g filter="url(#press)" clip-path="url(#c${i})">
      <ellipse cx="${cx}" cy="${cy}" rx="${CELL * 0.62}" ry="${CELL * 0.7}" fill="#b98f78"/>
      <ellipse cx="${cx - 6}" cy="${cy - 4}" rx="${CELL * 0.3}" ry="${CELL * 0.26}" fill="#d4ab92"/>
      <ellipse cx="${cx + 2}" cy="${cy + 26}" rx="${CELL * 0.22}" ry="${CELL * 0.06}" fill="#8a5f52"/>
    </g>
  </g>`;
}

function sheet() {
  let cells = "";
  let clips = "";
  for (let i = 0; i < 16; i++) {
    const x = GX + (i % 4) * (CELL + GAP);
    const y = GY + Math.floor(i / 4) * (CELL + GAP);
    clips += `<clipPath id="c${i}"><rect x="${x}" y="${y}" width="${CELL}" height="${CELL}"/></clipPath>`;
    cells += i === PRESSED ? pressed(x, y, i) : normal(x, y, i);
    cells += `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" fill="none" stroke="${FRAMES[i % FRAMES.length]}" stroke-width="3"/>`;
  }
  const gridW = 4 * CELL + 3 * GAP;
  // 오른쪽 띠: 반짝이와 제목 (파란 통신 화면 글꼴)
  let glitter = "";
  for (let k = 0; k < 40; k++) glitter += star(GX + gridW + 20 + rnd() * 150, 20 + rnd() * 460, 1.5 + rnd() * 3.5, pick(["#fff", "#e0e0ff", "#ffd6f0"]));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>
    ${clips}
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4"/></filter>
    <filter id="press"><feGaussianBlur stdDeviation="7"/></filter>
    <linearGradient id="silver" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d8d8e0"/><stop offset="0.5" stop-color="#9a9aa8"/><stop offset="1" stop-color="#e8e8f0"/></linearGradient>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="1" seed="3"/><feColorMatrix type="saturate" values="0"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#silver)"/>
  <rect x="${GX - 10}" y="${GY - 10}" width="${gridW + 20}" height="${gridW + 20}" fill="#fff"/>
  ${cells}
  <text x="${GX}" y="30" font-family="neodgm" font-size="26" fill="#1a1a6e">HGXWCH</text>
  <text x="${GX + 112}" y="30" font-family="neodgm" font-size="14" fill="#3a3a6a">1999</text>
  ${glitter}
  <rect x="${GX + gridW + 30}" y="${H - 120}" width="130" height="90" fill="#0000aa"/>
  <text x="${GX + gridW + 40}" y="${H - 96}" font-family="neodgm" font-size="16" fill="#fff">HGXWCH</text>
  <text x="${GX + gridW + 40}" y="${H - 72}" font-family="neodgm" font-size="16" fill="#ffff55">행운의 편지</text>
  <text x="${GX + gridW + 40}" y="${H - 48}" font-family="neodgm" font-size="16" fill="#fff">&gt; █</text>
  <rect width="${W}" height="${H}" filter="url(#grain)" opacity="0.08"/>
</svg>`;
}

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const list = SHOTS.map((c, i) => c && { w: CELL, h: CELL, back: BACKS[i % BACKS.length], zoom: c.zoom ?? 0.86, y: 1.075, people: c.people });
const taken = await withStudio(browser, root, (t) => shoot(t, list.filter(Boolean)));
const shots = list.map((c) => (c ? taken.shift() : null));
const html = `<!doctype html><html><head><style>
  @font-face { font-family: neodgm; src: url("${font}"); }
  html,body { margin:0; }
</style></head><body>${sheet()}</body></html>`;
const tab = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
await tab.setContent(html);
await tab.evaluate(() => document.fonts.ready);
await tab.locator("svg").screenshot({ path: out });
// 타이틀 화면 모니터 구석에 붙이는 16칸 낱장 (흰 테두리까지만)
const G = 4 * CELL + 3 * GAP + 20;
await tab.screenshot({ path: sheetOut, clip: { x: GX - 10, y: GY - 10, width: G, height: G } });
console.log(sheetOut);
await browser.close();
console.log(out);
