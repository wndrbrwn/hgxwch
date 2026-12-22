// 별사탕이 올린 사진 두 장 (자료실 사진.jpg). 사람이 찍은 사진이 오기 전까지 쓰는 대체 그림이다 (AI_TELLS.md).
// 실행: node scripts/gen_photos.mjs → public/assets/photos/photo_a2.png, photo_a3.png (320x240)
// - photo_a2 (act2 ev_photo_plus1 note): 부스 4컷. 뒤쪽 흐릿한 사람은 한 칸에만, 아주 작게. 확대해야 보인다.
// - photo_a3 (act3 ev_photo_room note): 얼굴이 렌즈에 눌려 알아볼 수 없다. 그 너머 배경은 반지하 창, 책상, 카세트.
// - 설명하는 글자를 넣지 않는다. 인물은 실루엣뿐. 확대 영역 좌표는 src/screens/Photo.tsx PHOTO_ZOOM과 맞춘다.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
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

/** 렌즈에 눌린 얼굴. 왼쪽 위 구석에 반지하 창과 그 아래 책상 모서리·카세트가 조금 보인다 */
function a3() {
  return `<rect width="320" height="240" fill="#1a1a1e"/>
  <!-- 반지하 창: 천장 가까이 가로로 긴 창, 쇠창살, 바깥 길바닥 빛 -->
  <rect x="14" y="10" width="96" height="34" fill="#3c4250"/>
  <rect x="14" y="30" width="96" height="14" fill="#55574f"/>
  ${Array.from({ length: 6 }, (_, i) => `<rect x="${22 + i * 15}" y="10" width="2.5" height="34" fill="#151515"/>`).join("")}
  <rect x="14" y="10" width="96" height="34" fill="none" stroke="#2a2a2a" stroke-width="3"/>
  <!-- 창 아래 책상 모서리와 카세트 -->
  <polygon points="0,96 118,88 124,104 0,114" fill="#2e2924"/>
  <polygon points="0,114 124,104 124,112 0,124" fill="#1f1b18"/>
  <g transform="rotate(-5 50 84)">
    <rect x="28" y="70" width="44" height="26" fill="#141414" stroke="#2b2b2b"/>
    <rect x="32" y="73" width="36" height="11" fill="#c8bd98"/>
    <rect x="39" y="87" width="22" height="6" fill="#0b0b0b"/>
  </g>
  <!-- 얼굴: 렌즈에 바짝, 알아볼 수 없게 -->
  <g filter="url(#press)">
    <ellipse cx="186" cy="132" rx="128" ry="146" fill="#b88c75"/>
    <ellipse cx="174" cy="118" rx="70" ry="58" fill="#d3a990"/>
    <ellipse cx="190" cy="196" rx="44" ry="10" fill="#875c50"/>
    <ellipse cx="148" cy="20" rx="90" ry="26" fill="#1a1412"/>
  </g>
  <!-- 스티커사진 틀 -->
  <rect x="2" y="2" width="316" height="236" fill="none" stroke="#ff8cc0" stroke-width="4"/>
  ${star(300, 20, 7, "#fff")}${star(286, 34, 4, "#fff")}${star(298, 222, 5, "#fff")}`;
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
const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 320, height: 240 } });
for (const [id, body] of [
  ["photo_a2", a2()],
  ["photo_a3", a3()],
]) {
  await tab.setContent(page(body));
  await tab.locator("svg").screenshot({ path: `${out}/${id}.png` });
  console.log(`${out}/${id}.png`);
}
await browser.close();
