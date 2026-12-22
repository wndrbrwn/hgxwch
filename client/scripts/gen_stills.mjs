// 4막 VHS 정지 화면을 그린다. 서버가 보내는 3장(act4.yaml vhs_still: pcbang_entrance, chulgeun_seat, notebook_page)과
// 클라이언트가 고르는 그림(말하는 사람의 뒷모습·손, 23번 자리, 정전 뒤·23:50 노트북, 집 현관, 규칙 노트 등; src/game/stills.ts).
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


// ---- 오프라인 인물 (act4.yaml offline_cast). 얼굴은 그리지 않는다: 뒷모습, 손, 모니터 불빛만 ----

/** PC방 자리 하나: 어두운 칸막이, 앞쪽 모니터 빛. 인물은 앞에 얹는다 */
function booth(glow = "#1d3550", extra = "") {
  return `<rect width="320" height="240" fill="#0a0b0e"/>
  <!-- 뒤쪽 줄의 다른 모니터들 (작고 흐리게) -->
  <rect x="14" y="52" width="40" height="28" fill="${glow}" opacity="0.35"/>
  <rect x="268" y="50" width="38" height="27" fill="${glow}" opacity="0.3"/>
  <!-- 칸막이 -->
  <rect x="0" y="40" width="70" height="150" fill="#121216"/><rect x="250" y="40" width="70" height="150" fill="#121216"/>
  <!-- 모니터 (뒤판이 두꺼운 CRT) -->
  <polygon points="96,40 224,40 232,148 88,148" fill="#202024"/>
  <rect x="104" y="48" width="112" height="84" fill="${glow}"/>
  <rect x="104" y="48" width="112" height="84" fill="#fff" opacity="0.06"/>
  ${extra}
  <!-- 모니터 빛이 책상에 번진다 -->
  <rect y="150" width="320" height="90" fill="#16140f"/>
  <polygon points="88,150 232,150 290,240 30,240" fill="${glow}" opacity="0.16"/>`;
}

/** 화면 속 글자 대신 줄 (DOS 통신 화면처럼) */
const screenRows = (x, y, n, w = 90) =>
  Array.from({ length: n }, (_, i) => `<rect x="${x}" y="${y + i * 8}" width="${Math.round(w * (0.4 + rnd() * 0.6))}" height="3" fill="#c8c8d8" opacity="0.5"/>`).join("");

/** 뒷모습: 어깨와 뒤통수 실루엣 */
function back(cx, color, hair = "#08080a", w = 150) {
  const h = w / 2;
  return `<path d="M${cx - h},240 Q${cx - h + 6},${178} ${cx - 34},${168} L${cx + 34},${168} Q${cx + h - 6},${178} ${cx + h},240 Z" fill="${color}"/>
  <ellipse cx="${cx}" cy="148" rx="27" ry="32" fill="${hair}"/>
  <rect x="${cx - 11}" y="168" width="22" height="10" fill="${hair}"/>`;
}

function sysop() {
  // 마른 체격, 은행 로고 점퍼(로고는 알아볼 수 없는 네모), 무릎 위 노트북 가방 끈
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">${booth("#1d3550", screenRows(112, 58, 8))}
  ${back(160, "#1b2433", "#0b0b0c", 120)}
  <rect x="186" y="196" width="16" height="9" fill="#5c6a7a" opacity="0.6"/>
  <!-- 가방 끈이 어깨에서 내려온다 -->
  <line x1="128" y1="176" x2="196" y2="240" stroke="#2a2621" stroke-width="7"/>
  <rect x="226" y="206" width="80" height="34" fill="#1c1a17"/><rect x="232" y="210" width="68" height="3" fill="#2b2823"/>
</svg>`;
}

function britpop() {
  // 체크 목도리, 한쪽 귀의 이어폰 줄
  const checks = Array.from({ length: 7 }, (_, i) => `<rect x="${112 + i * 14}" y="174" width="6" height="14" fill="#4a2d22" opacity="0.7"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">${booth("#1d3550", screenRows(112, 58, 6, 70))}
  ${back(160, "#24211d")}
  <rect x="108" y="170" width="104" height="20" fill="#6b5a3a"/>${checks}
  <rect x="108" y="178" width="104" height="3" fill="#3a2a1d" opacity="0.6"/>
  <!-- 이어폰: 오른쪽 귀에서 내려오는 가는 줄 -->
  <circle cx="186" cy="150" r="3" fill="#9a9a9a"/>
  <path d="M186,153 Q192,180 204,196 Q214,214 210,240" fill="none" stroke="#9a9a9a" stroke-width="1.2"/>
</svg>`;
}

function byeolsatang() {
  // 은빛 패딩, 머리핀, 품에 안은 스티커사진 앨범 모서리
  const quilt = Array.from({ length: 5 }, (_, i) => `<line x1="${92 + i * 2}" y1="${186 + i * 11}" x2="${228 - i * 2}" y2="${186 + i * 11}" stroke="#6d7077" stroke-width="1"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">${booth("#2a2246", screenRows(112, 58, 5, 60))}
  ${back(160, "#8d9199", "#0c0a0b", 160)}${quilt}
    <!-- 머리핀 하나, 뒤통수 옆 가장자리에 (가운데에 두면 눈처럼 보인다) -->
  <rect x="180" y="138" width="9" height="3" fill="#9a7184" transform="rotate(70 184 139)"/>
  <!-- 팔 아래로 삐져나온 앨범 (분홍 표지, 반짝이 점) -->
  <polygon points="228,196 290,184 300,240 236,240" fill="#b56a8b"/>
  <circle cx="262" cy="206" r="1.5" fill="#fff" opacity="0.8"/><circle cx="276" cy="218" r="1" fill="#fff" opacity="0.7"/><circle cx="250" cy="224" r="1.2" fill="#fff" opacity="0.6"/>
</svg>`;
}

function dawn3am() {
  // 경비 근무복 위 점퍼(어깨 견장 자국), 책상 위 디스켓 케이스와 손
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">${booth("#1d3550", screenRows(112, 58, 9, 96))}
  ${back(130, "#2b2a24", "#141313", 140)}
  <rect x="68" y="178" width="22" height="5" fill="#4a4636"/>
  <!-- 디스켓 케이스 (반투명 뚜껑, 꽂힌 디스켓 다섯 장) -->
  <rect x="208" y="174" width="78" height="40" fill="#2f3234" opacity="0.9"/>
  ${Array.from({ length: 5 }, (_, i) => `<rect x="${214 + i * 14}" y="168" width="11" height="24" fill="#16171a"/><rect x="${215 + i * 14}" y="170" width="9" height="5" fill="#8e8b80"/>`).join("")}
  <rect x="208" y="174" width="78" height="40" fill="#9fb2bf" opacity="0.12"/>
  <!-- 케이스에 얹은 손 -->
  <path d="M290,240 L268,206 Q262,198 252,200 L246,206 Q256,212 262,224 L270,240 Z" fill="#4b3c31"/>
</svg>`;
}

function eunhasu() {
  // 모니터 불빛에 반쯤 걸린 옆 그림자. 얼굴 대신 머리카락과 손, 작은 수첩
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">${booth("#1d3550", screenRows(112, 58, 7, 80))}
  <!-- 오른쪽 앞: 긴 머리 옆 실루엣 (얼굴 쪽은 머리카락에 가려 어둡다) -->
  <path d="M232,240 L236,150 Q240,104 276,100 Q312,104 316,150 L320,240 Z" fill="#070708"/>
  <path d="M236,150 Q238,120 252,108" fill="none" stroke="#1d3550" stroke-width="2" opacity="0.7"/>
  <!-- 책상 위 작은 수첩 (덮인 채), 그 위 손 -->
  <g transform="rotate(-8 150 196)">
    <rect x="122" y="178" width="54" height="38" fill="#5b3a32"/><rect x="122" y="178" width="5" height="38" fill="#3f2722"/>
    <path d="M150,216 Q156,196 172,192 L190,194 Q194,200 186,204 L168,206 Q164,214 162,224 Z" fill="#6d5a4e"/>
  </g>
</svg>`;
}

function counter() {
  // 카운터: 금전 출납기, 다이얼 전화기, 벽에 붙은 시간 요금표(글자 대신 줄), 사장의 팔뚝만
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
  <rect width="320" height="240" fill="#0c0c0f"/>
  <rect x="0" y="0" width="320" height="140" fill="#17171a"/>
  <rect x="190" y="24" width="96" height="70" fill="#a9a48f" opacity="0.75"/>
  ${Array.from({ length: 6 }, (_, i) => `<rect x="198" y="${32 + i * 10}" width="${50 + Math.round(rnd() * 26)}" height="4" fill="#3b3a36" opacity="0.7"/>`).join("")}
  <!-- 카운터 상판 -->
  <rect y="140" width="320" height="100" fill="#221d17"/><rect y="140" width="320" height="6" fill="#3a3128"/>
  <!-- 금전 출납기 -->
  <polygon points="36,92 124,92 132,146 28,146" fill="#2a2a2c"/><rect x="48" y="100" width="44" height="14" fill="#203820"/>
  <rect x="52" y="104" width="30" height="6" fill="#5fae5f" opacity="0.6"/>
  <!-- 다이얼 전화기 (수화기 얹힘) -->
  <rect x="160" y="116" width="66" height="30" fill="#6e2422"/>
  <path d="M156,112 Q193,98 230,112 L230,120 Q193,108 156,120 Z" fill="#7d2a27"/>
  <circle cx="193" cy="132" r="10" fill="#c7b9a0"/><circle cx="193" cy="132" r="3" fill="#6e2422"/>
  <!-- 사장의 팔뚝과 손 (상판 위에 걸친) -->
  <path d="M320,176 L262,168 Q246,166 244,176 Q246,184 262,186 L320,198 Z" fill="#3d3027"/>
  <rect width="320" height="240" fill="#c9b98a" opacity="0.04"/>
</svg>`;
}

function seat23() {
  // 23번 자리: 형광등 아래 맨 끝 자리, 꺼진 듯 어두운 모니터 앞 뒷모습. 고개는 아직 돌리지 않았다
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
  <rect width="320" height="240" fill="#08090b"/>
  <!-- 천장 형광등 줄 -->
  ${Array.from({ length: 3 }, (_, i) => `<rect x="${60 + i * 80}" y="10" width="48" height="4" fill="#cfd6d0" opacity="${0.5 - i * 0.12}"/>`).join("")}
  <!-- 통로 끝 벽, 자리 번호표 (숫자는 흐려 읽히지 않는다) -->
  <rect x="40" y="30" width="240" height="160" fill="#101114"/>
  <rect x="210" y="46" width="22" height="12" fill="#8a877b" opacity="0.5"/>
  <!-- 모니터: 거의 검은 화면, 아주 희미한 줄 -->
  <polygon points="110,64 210,64 216,146 104,146" fill="#18181b"/>
  <rect x="116" y="70" width="88" height="66" fill="#0b0f14"/>
  <rect x="122" y="80" width="40" height="2" fill="#2f3b48"/>
  <rect y="150" width="320" height="90" fill="#121110"/>
  ${back(160, "#141416", "#060607", 130)}
  <rect width="320" height="240" fill="#000" opacity="0.15"/>
</svg>`;
}

function laptopDark() {
  // 정전 뒤: 다 꺼진 PC방, 노트북 하나만 켜져 있다. 화면 속은 비워 둔다 (시계·색은 Laptop UI가 띄운다)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
  <rect width="320" height="240" fill="#030304"/>
  <!-- 꺼진 모니터들의 윤곽 -->
  ${[20, 250].map((x) => `<rect x="${x}" y="60" width="50" height="40" fill="#08080a" stroke="#0f0f12"/>`).join("")}
  <!-- 노트북 -->
  <polygon points="112,88 208,88 212,160 108,160" fill="#1b1b1e"/>
  <rect x="118" y="94" width="84" height="60" fill="#22365a"/>
  <rect x="118" y="94" width="84" height="60" fill="#fff" opacity="0.05"/>
  <polygon points="96,160 224,160 244,184 76,184" fill="#141416"/>
  <!-- 노트북 빛이 닿는 데까지만 보인다: 책상 가장자리, 디스켓 한 장 -->
  <polygon points="108,160 212,160 270,240 50,240" fill="#22365a" opacity="0.14"/>
  <rect x="236" y="190" width="18" height="18" fill="#101012"/>
</svg>`;
}

function homeHallway() {
  // 집 현관 (4막 집을 나설 때): 형광등 하나, 신발장, 운동화 두 켤레. 사람은 없다
  const shoe = (x, y, c) => `<path d="M${x},${y} q2,-10 16,-10 l14,4 q8,2 8,8 l0,4 l-38,0 z" fill="${c}"/><rect x="${x}" y="${y + 4}" width="38" height="3" fill="#9a968b"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
  <rect width="320" height="240" fill="#0e0f0d"/>
  <!-- 벽과 철문 -->
  <rect x="0" y="0" width="320" height="170" fill="#1d1e1a"/>
  <rect x="110" y="20" width="100" height="150" fill="#2a2d2b" stroke="#353834" stroke-width="3"/>
  <rect x="190" y="92" width="10" height="4" fill="#77756b"/>
  <circle cx="160" cy="52" r="3" fill="#0b0b0b"/>
  <!-- 신발장 -->
  <rect x="226" y="60" width="80" height="110" fill="#2b241b"/><line x1="266" y1="60" x2="266" y2="170" stroke="#1c1712"/>
  <!-- 현관 바닥 (한 단 낮다) -->
  <rect y="170" width="320" height="70" fill="#1a1914"/><rect y="170" width="320" height="4" fill="#2a2820"/>
  ${shoe(80, 206, "#c9c6bd")}${shoe(124, 208, "#b8b4a9")}${shoe(168, 204, "#5b5a57")}${shoe(210, 206, "#4e4d4a")}
  <!-- 위 형광등 빛 -->
  <rect width="320" height="240" fill="#d8e0d0" opacity="0.04"/>
</svg>`;
}


// ---- 주인공 반지하 방 (밤 끝 독백, src/screens/Modem.tsx NIGHT_END_STILLS). 사람은 손까지만 ----

/** 반지하 방 책상: 위쪽 작은 창(바깥 땅높이), CRT, 키보드. sky는 창 밖 색 */
function room(sky, screen, extra = "") {
  return `<rect width="320" height="240" fill="#0c0d0c"/>
  <rect width="320" height="170" fill="#191a17"/>
  <!-- 천장 가까운 창: 바깥은 길바닥 높이, 쇠창살 -->
  <rect x="200" y="6" width="96" height="34" fill="${sky}"/>
  ${Array.from({ length: 5 }, (_, i) => `<rect x="${206 + i * 20}" y="6" width="3" height="34" fill="#0b0b0a"/>`).join("")}
  <rect x="200" y="32" width="96" height="8" fill="#141410" opacity="0.8"/>
  <!-- 벽지 얼룩 -->
  <ellipse cx="52" cy="40" rx="30" ry="14" fill="#211f19" opacity="0.7"/>
  <!-- 책상 -->
  <rect y="160" width="320" height="80" fill="#2a2219"/><rect y="160" width="320" height="4" fill="#3a3023"/>
  <!-- CRT 모니터 -->
  <polygon points="84,58 220,58 228,158 76,158" fill="#2b2a27"/>
  <rect x="94" y="68" width="116" height="80" fill="${screen}"/>
  ${extra}`;
}

/** 키보드와 그 위 두 손 (손등만) */
const keyboardHands = (dy = 0) => `<polygon points="70,${184 + dy} 236,${184 + dy} 250,${214 + dy} 56,${214 + dy}" fill="#b4ad98"/>
  ${Array.from({ length: 4 }, (_, r) => `<line x1="${64 + r * 2}" y1="${191 + dy + r * 6}" x2="${242 - r * 2}" y2="${191 + dy + r * 6}" stroke="#8d8776" stroke-width="1"/>`).join("")}
  <path d="M96,240 L104,${200 + dy} Q112,${190 + dy} 126,${194 + dy} L136,${206 + dy} Q130,${214 + dy} 128,240 Z" fill="#5a4538"/>
  <path d="M226,240 L216,${200 + dy} Q206,${190 + dy} 192,${194 + dy} L184,${206 + dy} Q190,${214 + dy} 192,240 Z" fill="#5a4538"/>`;

function roomN1() {
  // 첫 밤이 끝난 04:00: 파란 통신 화면, 키보드 위 두 손. 창 밖은 아직 깜깜
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">${room("#0d1016", "#1d2f8f", screenRows(100, 76, 8, 96))}
  ${keyboardHands()}
  <rect width="320" height="240" fill="#1d2f8f" opacity="0.06"/>
</svg>`;
}

function roomN2() {
  // 둘째 밤 뒤: 꺼진 화면, 손은 키보드에서 내려와 책상 끝에. 창 밖이 회색으로 밝아 온다. 쌓인 문제집
  const books = Array.from({ length: 6 }, (_, i) => `<rect x="${246 + (i % 2) * 3}" y="${150 - i * 7}" width="58" height="7" fill="${["#6b5d48", "#4c5a63", "#7a6a3a", "#5d4b4b", "#56603f", "#6d6a62"][i]}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">${room("#3b3e40", "#0b0d0e", `<rect x="100" y="74" width="40" height="22" fill="#222" opacity="0.6"/>${books}`)}
  <polygon points="70,184 236,184 250,214 56,214" fill="#9e9884"/>
  <path d="M10,240 L22,206 Q30,196 46,200 L54,212 Q46,222 44,240 Z" fill="#4e3c31"/>
  <rect width="320" height="240" fill="#8a9096" opacity="0.05"/>
</svg>`;
}

function roomN3() {
  // 셋째 밤 뒤: 방 구석 선반. 두꺼운 졸업앨범(등에 글자 없음), 디스켓 몇 장. 카세트는 두지 않는다 (카세트는 동생 방 소품)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
  <rect width="320" height="240" fill="#0b0b0a"/>
  <!-- 구석 두 벽 -->
  <polygon points="0,0 170,30 170,240 0,240" fill="#17171a"/><polygon points="170,30 320,0 320,240 170,240" fill="#1b1b18"/>
  <!-- 선반 두 칸 -->
  <polygon points="60,110 170,120 290,108 290,116 170,128 60,118" fill="#2e271d"/>
  <polygon points="60,170 170,182 290,168 290,176 170,190 60,178" fill="#2e271d"/>
  <!-- 윗칸: 세워 꽂은 졸업앨범 (짙은 남색 천 표지, 금박 자국만) -->
  <rect x="150" y="62" width="22" height="56" fill="#1d2433"/><rect x="154" y="70" width="14" height="3" fill="#8a7a4a" opacity="0.6"/>
  <rect x="174" y="70" width="10" height="48" fill="#3a2f26"/><rect x="186" y="74" width="8" height="44" fill="#4a4440"/>
  <!-- 아랫칸: 디스켓 몇 장, 다 쓴 볼펜 -->
  ${Array.from({ length: 4 }, (_, i) => `<rect x="${92 + i * 6}" y="${150 - i * 3}" width="28" height="28" fill="#1a1a1e" transform="rotate(${i * 4 - 6} ${106 + i * 6} ${164 - i * 3})"/>`).join("")}
  <rect x="200" y="164" width="40" height="3" fill="#2c3a6a" transform="rotate(-8 220 165)"/>
  <!-- 창에서 들어온 희미한 빛 줄 -->
  <polygon points="320,20 230,60 230,72 320,40" fill="#a8acaa" opacity="0.05"/>
</svg>`;
}

function roomN4() {
  // 넷째 밤 뒤(31일 아침): 책상 앞 벽에 붙은 1999년 12월 달력, 지난 날짜에 X. 숫자는 쓰지 않는다
  const cells = [];
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 7; c++) {
      const x = 104 + c * 16, y = 56 + r * 14;
      cells.push(`<rect x="${x}" y="${y}" width="15" height="13" fill="none" stroke="#6d6858" stroke-width="0.6"/>`);
      const day = r * 7 + c - 2; // 12월 1일이 수요일
      if (day >= 0 && day < 30) cells.push(`<path d="M${x + 3},${y + 3} L${x + 12},${y + 10} M${x + 12},${y + 3} L${x + 3},${y + 10}" stroke="#7a2222" stroke-width="1"/>`);
    }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
  <rect width="320" height="240" fill="#141512"/>
  <!-- 달력 종이 (위쪽 사진 칸은 흐린 풍경, 아래 날짜 칸) -->
  <g transform="rotate(1.5 160 100)">
    <rect x="96" y="10" width="128" height="128" fill="#bdb6a0"/>
    <rect x="104" y="16" width="112" height="30" fill="#5b6b72"/><polygon points="104,46 140,28 170,40 216,24 216,46" fill="#3e4a44"/>
    ${cells.join("")}
    <circle cx="160" cy="12" r="2" fill="#333"/>
  </g>
  <!-- 책상 끝과 꺼진 모니터 모서리 -->
  <rect y="190" width="320" height="50" fill="#2a2219"/>
  <polygon points="250,120 320,112 320,190 250,190" fill="#232220"/>
  <rect width="320" height="240" fill="#c9c3a8" opacity="0.04"/>
</svg>`;
}


function trackerLaptop() {
  // 0000의 노트북 트래커 화면 (4막 tracker_view): 채널 네 줄의 패턴 칸, 글자 대신 짧은 막대. 샘플 이름 칸은 UI(list_reveal)가 띄운다
  const rows = [];
  for (let r = 0; r < 12; r++)
    for (let c = 0; c < 4; c++) {
      const on = rnd() < 0.45;
      rows.push(`<rect x="${122 + c * 20}" y="${100 + r * 4}" width="${on ? 14 : 4}" height="2" fill="${on ? "#9fd0e8" : "#38506a"}"/>`);
    }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
  <rect width="320" height="240" fill="#0a0b0e"/>
  <rect y="170" width="320" height="70" fill="#1b1814"/>
  <!-- 노트북 (화면을 기울여 연 채) -->
  <polygon points="104,76 216,76 222,166 98,166" fill="#1e1e22"/>
  <rect x="112" y="84" width="96" height="74" fill="#101826"/>
  <rect x="112" y="84" width="96" height="8" fill="#2f4766"/>
  ${rows.join("")}
  <rect x="112" y="150" width="96" height="2" fill="#9fd0e8" opacity="0.5"/>
  <polygon points="88,166 232,166 252,192 68,192" fill="#2a2a2e"/>
  <!-- 노트북 가방이 옆에 -->
  <rect x="246" y="150" width="62" height="44" fill="#151412"/>
  <polygon points="98,166 222,166 290,240 30,240" fill="#2f4766" opacity="0.12"/>
</svg>`;
}

function counterPhone() {
  // 엔딩 D: 카운터 전화. 수화기를 든 손 (얼굴 없음), 다이얼은 돌아가는 중이 아니다
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
  <rect width="320" height="240" fill="#060607"/>
  <rect y="150" width="320" height="90" fill="#1a1612"/>
  <!-- 전화기 몸체와 다이얼 -->
  <rect x="96" y="150" width="120" height="50" fill="#5a1d1b"/>
  <circle cx="156" cy="176" r="20" fill="#bfb29a"/><circle cx="156" cy="176" r="6" fill="#5a1d1b"/>
  ${Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 1.6 + 0.9; return `<circle cx="${(156 + Math.cos(a) * 14).toFixed(1)}" cy="${(176 + Math.sin(a) * 14).toFixed(1)}" r="2.4" fill="#3a1412"/>`; }).join("")}
  <!-- 꼬인 선이 위로 -->
  <path d="M100,160 q-10,-8 -4,-16 q6,-8 -2,-16 q-8,-8 0,-16 q8,-8 0,-16 q-6,-6 4,-14" fill="none" stroke="#4a1816" stroke-width="3"/>
  <!-- 수화기와 그것을 든 손 (오른쪽 위로 들려 있다) -->
  <path d="M120,58 Q170,40 214,58 L208,74 Q170,60 128,74 Z" fill="#6a2220"/>
  <path d="M168,62 L200,52 Q220,50 232,66 L260,120 L232,132 L204,82 Q190,74 176,76 Z" fill="#4e3c31"/>
  <!-- 창밖 없음, 노트북 빛만 왼쪽에서 -->
  <polygon points="0,90 60,110 60,240 0,240" fill="#22365a" opacity="0.1"/>
</svg>`;
}

function laptopLit() {
  // 23:50 (ev_last_log): 서비스 중단 공지가 뜬 뒤에도 노트북 속 대화방이 열려 있다. 형광등은 아직 켜져 있다.
  // 글자는 없다. 공지 띠(회색)와 대화 줄, 맨 아래 한 줄만 조금 밝다 (그 줄을 읽게 하는 건 로그 쪽이다)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
  <rect width="320" height="240" fill="#121317"/>
  <!-- 천장 형광등 두 줄, 뒤쪽 모니터들 -->
  <rect x="40" y="10" width="90" height="4" fill="#d8dccf" opacity="0.5"/><rect x="190" y="10" width="90" height="4" fill="#d8dccf" opacity="0.5"/>
  ${[18, 70, 236, 280].map((x) => `<rect x="${x}" y="54" width="30" height="22" fill="#1d3550" opacity="0.3"/>`).join("")}
  <rect y="168" width="320" height="72" fill="#1d1a15"/>
  <!-- 노트북 -->
  <polygon points="100,70 220,70 226,168 94,168" fill="#1e1e22"/>
  <rect x="108" y="78" width="104" height="82" fill="#1a2c4a"/>
  <rect x="108" y="78" width="104" height="9" fill="#8a8a90"/>
  ${screenRows(112, 94, 7, 84)}
  <rect x="112" y="150" width="88" height="3" fill="#e8e8f0" opacity="0.85"/>
  <polygon points="84,168 236,168 256,194 64,194" fill="#2a2a2e"/>
  <!-- 식은 컵라면 용기, 꺼 둔 이어폰 줄 -->
  <rect x="262" y="176" width="26" height="22" fill="#b9ae94"/>
  <path d="M40,200 q20,-14 30,0 q10,14 26,-4" fill="none" stroke="#0c0c0e" stroke-width="2"/>
  <polygon points="94,168 226,168 284,240 36,240" fill="#1a2c4a" opacity="0.12"/>
</svg>`;
}

function ruleNoteDesk() {
  // 4막 지목 (ev_rule_note_accusation): 내 규칙 노트를 PC방 책상에 펼쳐 둔 채. 번호 줄마다 뭉개진 글씨, 몇 줄은 그어 지웠다
  const lines = [];
  for (let i = 0; i < 12; i++) {
    const y = 74 + i * 11;
    const x = i < 6 ? 62 : 172;
    const yy = i < 6 ? y : y - 66;
    lines.push(`<rect x="${x}" y="${yy - 4}" width="6" height="6" fill="#3b3a44" opacity="0.7"/>${scribble(x + 10, yy, 60 + rnd() * 20, 4)}`);
    if (rnd() < 0.3) lines.push(`<line x1="${x + 8}" y1="${yy}" x2="${x + 70}" y2="${yy - 1}" stroke="#3b3a44" stroke-width="1.4"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
  <rect width="320" height="240" fill="#1a1712"/>
  <!-- 키보드 끝자락 -->
  <polygon points="0,0 320,0 320,26 0,40" fill="#9c968a" opacity="0.35"/>
  <!-- 펼친 스프링 노트 -->
  <polygon points="50,54 160,58 160,206 46,200" fill="#d9d3c2"/>
  <polygon points="160,58 272,52 278,198 160,206" fill="#d4cebd"/>
  ${Array.from({ length: 12 }, (_, i) => `<circle cx="160" cy="${66 + i * 12}" r="2.5" fill="none" stroke="#5a5a60"/>`).join("")}
  ${lines.join("")}
  <!-- 볼펜, 손등 일부(왼쪽 아래) -->
  <line x1="200" y1="214" x2="290" y2="170" stroke="#24324a" stroke-width="4"/>
  <path d="M0,240 L0,196 Q30,186 58,204 L78,240 Z" fill="#5c463a"/>
  <polygon points="40,0 280,0 320,240 0,240" fill="#1d3550" opacity="0.08"/>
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
  ["sysop_back", sysop()],
  ["britpop_back", britpop()],
  ["byeolsatang_back", byeolsatang()],
  ["dawn3am_back", dawn3am()],
  ["eunhasu_hands", eunhasu()],
  ["counter_desk", counter()],
  ["seat_23_back", seat23()],
  ["laptop_dark", laptopDark()],
  ["home_hallway", homeHallway()],
  ["room_n1", roomN1()],
  ["room_n2", roomN2()],
  ["room_n3", roomN3()],
  ["room_n4", roomN4()],
  ["tracker_laptop", trackerLaptop()],
  ["counter_phone", counterPhone()],
  ["laptop_lit", laptopLit()],
  ["rule_note_desk", ruleNoteDesk()],
]) {
  await tab.setContent(page(svg));
  await tab.evaluate(() => document.fonts.ready);
  await tab.locator(".f").screenshot({ path: `${out}/${id}.png` });
  console.log(`${out}/${id}.png`);
}
await browser.close();
