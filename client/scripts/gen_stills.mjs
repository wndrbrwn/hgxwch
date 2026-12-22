// 4막 PC방 VHS 정지 화면 3장을 그린다 (act4.yaml vhs_still: pcbang_entrance, chulgeun_seat, notebook_page).
// 사람이 찍은 스틸이 오기 전까지 쓰는 대체 그림이다 (AI_TELLS.md). 실행: node scripts/gen_stills.mjs
// - chulgeun_seat는 1인칭 걷기 장면(src/fx/PcbangWalk.tsx)의 마지막 프레임을 그대로 쓴다.
// - 글자를 지어내지 않는다: 수첩 글씨와 모서리 숫자는 알아볼 수 없는 낙서로만 그린다 (본문은 서버 text_insert가 띄운다).
// - 잡음·주사선·번짐을 얹어 테이프에서 뽑은 화면처럼 만든다. 밝기는 어둡게.
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { handDefs, handLine, HANDS } from "./hand.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(root, "public/assets/vhs/stills");
const font = `data:font/woff2;base64,${readFileSync(resolve(root, "public/assets/fonts/neodgm.woff2")).toString("base64")}`;

// 같은 결과가 나오게 고정 씨앗 난수
let seed = 222;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

/** 알아볼 수 없는 손글씨 한 줄 (구불구불한 선) */
function scribble(x, y, w, h) {
  let d = `M${x},${y}`;
  for (let cx = x; cx < x + w; cx += 3 + rnd() * 3) d += ` L${cx.toFixed(1)},${(y + (rnd() - 0.5) * h).toFixed(1)}`;
  return `<path d="${d}" fill="none" stroke="#3b3a44" stroke-width="0.9" stroke-linejoin="round" opacity="0.85"/>`;
}

function entrance() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
  <rect width="320" height="240" fill="#0b0c10"/>
  <!-- 건물 벽과 인도 -->
  <rect x="0" y="40" width="320" height="170" fill="#1a1a1d"/>
  <rect x="0" y="205" width="320" height="35" fill="#151412"/>
  <!-- 옛 호프집 간판 자국: 벽보다 조금 밝은 테두리와 나사 구멍, 글자는 없다 -->
  <rect x="50" y="62" width="220" height="40" fill="#232325" stroke="#2d2c29" stroke-width="2"/>
  <circle cx="56" cy="96" r="1.4" fill="#0e0e0e"/><circle cx="264" cy="96" r="1.4" fill="#0e0e0e"/>
  <rect x="96" y="92" width="22" height="4" fill="#28272a"/><rect x="140" y="91" width="40" height="5" fill="#28272a"/>
  <!-- 새 간판 (조금 작고 비뚤게 덧단) -->
  <g transform="rotate(-1.2 160 70)">
    <rect x="80" y="56" width="160" height="30" fill="#c9c3a8"/>
    <text x="160" y="79" font-family="neodgm" font-size="22" fill="#7a1d1d" text-anchor="middle">PC 게임방</text>
  </g>
  <!-- 유리문: 안쪽 모니터 빛이 푸르게 비친다 -->
  <rect x="118" y="108" width="84" height="98" fill="#0f1620" stroke="#33332f" stroke-width="3"/>
  <line x1="160" y1="108" x2="160" y2="206" stroke="#33332f" stroke-width="2"/>
  <rect x="124" y="140" width="30" height="16" fill="#1d3550" opacity="0.7"/>
  <rect x="166" y="150" width="30" height="14" fill="#1d3550" opacity="0.5"/>
  <!-- 문에 붙은 종이 (글자 대신 줄) -->
  <rect x="128" y="116" width="22" height="18" fill="#b9b4a2" opacity="0.8"/>
  ${scribble(131, 121, 16, 2)}${scribble(131, 126, 14, 2)}${scribble(131, 130, 12, 2)}
  <rect x="149" y="171" width="4" height="10" fill="#57544c"/><rect x="167" y="171" width="4" height="10" fill="#57544c"/>
  <!-- 계단 두 칸 -->
  <rect x="110" y="206" width="100" height="6" fill="#25231f"/><rect x="104" y="212" width="112" height="6" fill="#1f1d1a"/>
  <!-- 옆 창문 (블라인드 내림) -->
  <rect x="24" y="112" width="70" height="70" fill="#121318"/>
  <rect x="226" y="112" width="70" height="70" fill="#121318"/>
  ${Array.from({ length: 9 }, (_, i) => `<line x1="24" y1="${116 + i * 7}" x2="94" y2="${116 + i * 7}" stroke="#1d1e24"/><line x1="226" y1="${116 + i * 7}" x2="296" y2="${116 + i * 7}" stroke="#1d1e24"/>`).join("")}
  <!-- 가로등 빛이 위에서 비스듬히 -->
  <polygon points="250,0 320,0 320,120" fill="#c9b98a" opacity="0.05"/>
</svg>`;
}

function notebook() {
  HANDS.eunhasu.size = 12; // 수첩 한 장에 맞는 크기
  const lines = [];
  // 오른쪽 장: 위쪽 세 줄은 앞 사람들 (알아볼 수 없는 낙서), 아래는 은하수 필체로 '4번' (act4.yaml text_insert 그대로)
  for (let i = 0; i < 3; i++) lines.push(scribble(170, 60 + i * 15, 70 + rnd() * 50, 4));
  const four = ["4번. 남. 고3 졸업.", "봉투 뜯어서 손에", "쥐고 있었음.", "모른다고 함.", "현관에 운동화", "두 켤레."];
  four.forEach((t, i) => lines.push(handLine(t, 170, 112 + i * 15, "eunhasu").svg));
  // 왼쪽 장: 긴 메모
  for (let i = 0; i < 9; i++) lines.push(scribble(42, 64 + i * 15, 80 + rnd() * 28, 4));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
  <defs>${handDefs()}</defs>
  <rect width="320" height="240" fill="#0d0e12"/>
  <!-- 책상 -->
  <rect y="150" width="320" height="90" fill="#1f1b17"/>
  <!-- 펼친 수첩 (위에서 비스듬히) -->
  <g transform="rotate(-4 160 120)">
    <polygon points="30,40 158,46 158,206 26,198" fill="#a9a493"/>
    <polygon points="162,46 294,40 298,198 162,206" fill="#b2ad9b"/>
    <line x1="160" y1="44" x2="160" y2="207" stroke="#6a6658" stroke-width="2"/>
    ${Array.from({ length: 10 }, (_, i) => `<line x1="34" y1="${60 + i * 15}" x2="154" y2="${62 + i * 15}" stroke="#8f8a7a" stroke-width="0.5"/>`).join("")}
    ${lines.join("")}
    <!-- 첫 장 모서리: 아주 작은 글씨 자국 (확대해야 무엇인지 안다) -->
    ${scribble(266, 186, 20, 1.5)}
  </g>
  <!-- 손 그림자와 모니터 빛 -->
  <polygon points="0,240 0,170 60,150 90,240" fill="#000" opacity="0.35"/>
  <rect width="320" height="240" fill="#1d3550" opacity="0.12"/>
</svg>`;
}

/** 테이프 질감: 잡음, 주사선, 살짝 번짐, 가장자리 어둡게 */
function page(svg) {
  return `<!doctype html><html><head><style>
  @font-face { font-family: neodgm; src: url("${font}"); }
  html,body { margin:0; background:#000; }
  .f { position:relative; width:320px; height:240px; overflow:hidden; }
  .f > svg { position:absolute; inset:0; width:320px; height:240px; filter: blur(0.45px) saturate(0.8) contrast(0.95); }
  .n { position:absolute; inset:0; }
  </style></head><body><div class="f">${svg}
  <svg class="n" viewBox="0 0 320 240" xmlns="http://www.w3.org/2000/svg">
    <filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="1" seed="7"/><feColorMatrix type="saturate" values="0"/></filter>
    <rect width="320" height="240" filter="url(#g)" opacity="0.13"/>
    ${Array.from({ length: 120 }, (_, i) => `<rect y="${i * 2}" width="320" height="1" fill="#000" opacity="0.16"/>`).join("")}
    <radialGradient id="v" cx="50%" cy="50%" r="70%"><stop offset="60%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.6"/></radialGradient>
    <rect width="320" height="240" fill="url(#v)"/>
    <rect y="214" width="320" height="3" fill="#fff" opacity="0.05"/>
  </svg></div></body></html>`;
}

const vite = await createServer({ root, logLevel: "error", server: { middlewareMode: true }, appType: "custom" });
const { PcbangWalkScene } = await vite.ssrLoadModule("/src/fx/PcbangWalk.tsx");
await vite.close();
const seat = renderToStaticMarkup(createElement(PcbangWalkScene, { progress: 1 })).replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 320, height: 240 } });
for (const [id, svg] of [
  ["pcbang_entrance", entrance()],
  ["chulgeun_seat", seat],
  ["notebook_page", notebook()],
]) {
  await tab.setContent(page(svg));
  await tab.evaluate(() => document.fonts.ready);
  await tab.locator(".f").screenshot({ path: `${out}/${id}.png` });
  console.log(`${out}/${id}.png`);
}
await browser.close();
