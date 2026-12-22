// 스토어 대표 이미지: 스티커사진 16칸 (style-guide 1.2, 2.x "15칸은 회원들의 평범한 사진이고, 한 칸만 렌즈에 눌린 얼굴").
// 사람이 찍은 사진이 오기 전까지 쓰는 대체 그림이다 (AI_TELLS.md). 실행: node scripts/gen_sticker16.mjs
// - 인물은 흐릿한 실루엣뿐 (얼굴을 그리지 않는다). 칸 꾸밈은 별·하트·반짝이 도형만, 지어낸 글귀는 넣지 않는다.
// - 크기 630x500 (스토어 표지 비율). 결과: public/assets/logo/store_sticker16.png, 16칸 낱장 sticker16_sheet.png (타이틀)
import { chromium } from "@playwright/test";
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
const SKIN = ["#e2b899", "#d9a989", "#eac3a6", "#cf9e7f"];
const HAIR = ["#1d1716", "#2b211c", "#3a2a22", "#4a3426"];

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
  `<path d="M${x},${y + s * 0.3} C${x},${y - s * 0.2} ${x - s},${y - s * 0.2} ${x - s},${y + s * 0.3} C${x - s},${y + s * 0.7} ${x},${y + s} ${x},${y + s * 1.1} C${x},${y + s} ${x + s},${y + s * 0.7} ${x + s},${y + s * 0.3} C${x + s},${y - s * 0.2} ${x},${y - s * 0.2} ${x},${y + s * 0.3} Z" fill="${fill}"/>`;

/** 평범한 칸: 1~3명 상반신 실루엣, 흐리게 */
function normal(x, y, i) {
  const n = 1 + Math.floor(rnd() * 3);
  let people = "";
  for (let k = 0; k < n; k++) {
    const cx = x + CELL * ((k + 1) / (n + 1)) + (rnd() - 0.5) * 8;
    const hy = y + CELL * 0.42 + (rnd() - 0.5) * 10;
    const r = CELL * (0.13 + rnd() * 0.04) * (n === 1 ? 1.4 : 1);
    const skin = pick(SKIN);
    const hair = pick(HAIR);
    people += `<ellipse cx="${cx}" cy="${hy + r * 2.4}" rx="${r * 1.9}" ry="${r * 1.3}" fill="${pick(["#2c3550", "#e9e4e0", "#5a2f3c", "#384a3a", "#202020"])}"/>`;
    people += `<ellipse cx="${cx}" cy="${hy}" rx="${r}" ry="${r * 1.15}" fill="${skin}"/>`;
    people += `<path d="M${cx - r * 1.1},${hy + r * 0.2} Q${cx - r * 1.2},${hy - r * 1.4} ${cx},${hy - r * 1.25} Q${cx + r * 1.2},${hy - r * 1.4} ${cx + r * 1.1},${hy + r * 0.2} Q${cx + r * 0.7},${hy - r * 0.6} ${cx},${hy - r * 0.6} Q${cx - r * 0.7},${hy - r * 0.6} ${cx - r * 1.1},${hy + r * 0.2} Z" fill="${hair}"/>`;
  }
  let deco = "";
  for (let k = 0; k < 3; k++) {
    const dx = x + 8 + rnd() * (CELL - 16);
    const dy = y + 8 + rnd() * 18;
    deco += rnd() < 0.5 ? star(dx, dy, 4 + rnd() * 3, "#fff") : heart(dx, dy, 4 + rnd() * 2, pick(["#ff5fa2", "#fff"]));
  }
  return `<g>
    <rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" fill="${BACKS[i % BACKS.length]}"/>
    <g filter="url(#soft)" clip-path="url(#c${i})">${people}</g>
    ${deco}
  </g>`;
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
    <filter id="soft"><feGaussianBlur stdDeviation="1.6"/></filter>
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

const html = `<!doctype html><html><head><style>
  @font-face { font-family: neodgm; src: url("${font}"); }
  html,body { margin:0; }
</style></head><body>${sheet()}</body></html>`;
const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: W, height: H } });
await tab.setContent(html);
await tab.evaluate(() => document.fonts.ready);
await tab.locator("svg").screenshot({ path: out });
// 타이틀 화면 모니터 구석에 붙이는 16칸 낱장 (흰 테두리까지만)
const G = 4 * CELL + 3 * GAP + 20;
await tab.screenshot({ path: sheetOut, clip: { x: GX - 10, y: GY - 10, width: G, height: G } });
console.log(sheetOut);
await browser.close();
console.log(out);
