// 방에 쓰는 텍스처. 전부 코드로 칠한다 (AI_TELLS.md: 사람이 사진 텍스처로 바꿀 수 있다).
// 실제 상표는 쓰지 않는다. 글자는 게임 글꼴(NeoDunggeunmo)로 찍어 읽히게 한다.
import { Atlas, rng, type Paint, type Tile } from "./engine";
import { aged, bricks, concrete as rough, fabric, plaster, plastic, snow as snowfall, wood } from "./materials";

type C2 = CanvasRenderingContext2D;
const FONT = (px: number) => `${px}px "NeoDunggeunmo", monospace`;

function text(c: C2, s: string, x: number, y: number, color: string, px = 16) {
  c.font = FONT(px);
  c.textBaseline = "top";
  c.fillStyle = color;
  c.fillText(s, x, y);
}

type P = Paint;

/** 누런 비닐 장판: 인쇄된 나뭇결, 이음매, 끌린 자국, 눌린 자국 */
const jangpan: P = (c, w, h) => {
  wood([176, 126, 62], 11, 4)(c, w, h);
  const r = rng(12);
  for (let i = 0; i < 26; i++) {
    c.strokeStyle = r() < 0.6 ? "rgba(70,44,18,.16)" : "rgba(255,226,160,.14)";
    c.lineWidth = 0.6 + r();
    const [x, y] = [r() * w, r() * h];
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + r() * 40 - 20, y + r() * 10, x + r() * 70 - 35, y + r() * 20 - 10);
    c.stroke();
  }
  c.fillStyle = "rgba(48,28,10,.2)";
  for (let i = 0; i < 5; i++) {
    c.beginPath();
    c.ellipse(r() * w, r() * h, 3 + r() * 5, 2 + r() * 3, 0, 0, 7);
    c.fill();
  }
};

/**
 * 색 바랜 벽지: 가는 세로줄 사이로 넝쿨과 작은 장미. 이어 붙인다.
 * stage 1~4: 밤이 갈수록 넝쿨이 줄을 넘어 자라고 꽃이 벌어진다. 아무도 말하지 않는다.
 */
const papered = (stage: number): P => (c, w, h) => {
  const extra = rng(300);
  plaster([198, 188, 158], 21, 0.55)(c, w, h);
  const s = w / 256;
  c.save();
  c.scale(s, s);
  for (const x of [0, 128]) {
    c.fillStyle = "rgba(140,128,96,.42)";
    c.fillRect(x, 0, 2, 256);
    c.fillRect(x + 7, 0, 1, 256);
    c.fillStyle = "rgba(226,214,182,.5)";
    c.fillRect(x + 3, 0, 3, 256);
  }
  const vine = (x0: number, shift: number) => {
    for (const k of [-1, 0, 1]) {
      const oy = k * 256 + shift;
      c.strokeStyle = "rgba(96,112,74,.62)";
      c.lineWidth = 1.8;
      c.beginPath();
      c.moveTo(x0, oy);
      c.bezierCurveTo(x0 + 26, oy + 42, x0 - 26, oy + 86, x0, oy + 128);
      c.bezierCurveTo(x0 + 26, oy + 170, x0 - 26, oy + 214, x0, oy + 256);
      c.stroke();
      for (let i = 0; i < 8; i++) {
        const y = oy + 12 + i * 32;
        const x = x0 + Math.sin(((y - oy) / 128) * Math.PI * 2) * 7.5;
        const d = i % 2 ? 1 : -1;
        c.fillStyle = i % 3 ? "rgba(104,122,82,.7)" : "rgba(130,142,98,.65)";
        c.beginPath();
        c.ellipse(x + d * 9, y, 8, 3.4, d * -0.6, 0, 7);
        c.fill();
      }
      for (const [y, d] of [[46, 1], [110, -1], [174, 1], [238, -1]] as const) rose(x0 + d * 13, oy + y, 0.8 + stage * 0.2);
    }
  };
  /** 줄을 넘어 뻗는 덩굴손: 가늘게 갈라지며 옆 줄기를 찾아간다 */
  const creep = (x: number, y: number, a: number, len: number, wide: number) => {
    c.strokeStyle = `rgba(74,88,58,${0.4 + wide * 0.2})`;
    c.lineWidth = wide;
    c.beginPath();
    c.moveTo(x, y);
    for (let i = 0; i < len; i++) {
      a += (extra() - 0.5) * 0.55;
      x += Math.cos(a) * 4;
      y += Math.sin(a) * 4;
      c.lineTo(x, y);
      if (wide > 0.7 && extra() < 0.13) {
        c.stroke();
        creep(x, y, a + (extra() < 0.5 ? 0.9 : -0.9), len * 0.5, wide * 0.6);
        c.lineWidth = wide;
        c.strokeStyle = `rgba(74,88,58,${0.4 + wide * 0.2})`;
        c.beginPath();
        c.moveTo(x, y);
      }
    }
    c.stroke();
    if (extra() < 0.24 * (stage - 1)) rose(x, y, 0.35 + stage * 0.14);
  };
  const rose = (x: number, y: number, k: number) => {
    for (const [r0, col] of [[9.5, "rgba(164,96,88,.72)"], [7, "rgba(190,122,108,.8)"], [4.4, "rgba(150,78,74,.8)"], [2, "rgba(214,168,136,.9)"]] as const) {
      const r = r0 * k;
      c.fillStyle = col;
      c.beginPath();
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const q = r * (1 + 0.14 * Math.sin(a * 5 + r));
        c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
      }
      c.fill();
    }
    // 벌어질수록 가운데가 깊어진다
    if (stage > 2) {
      c.fillStyle = `rgba(38,14,18,${0.3 * (stage - 2)})`;
      c.beginPath();
      c.ellipse(x, y, 2.6 * k * (stage - 2), 2 * k * (stage - 2), 0.4, 0, 7);
      c.fill();
    }
  };
  vine(68, 0);
  vine(196, 64);
  // 가장자리를 넘지 않는 안쪽에서만 자라 이음매가 어긋나지 않는다
  for (let i = 0; i < (stage - 1) * 7; i++) creep(60 + extra() * 140, 60 + extra() * 136, extra() * 6.3, 8 + extra() * 9 * stage * 0.6, 1.5);
  c.restore();
};
export const wallpaperPaint = (stage: number): P => aged(papered(stage), 23, 1.1);
/** 반지하 벽 아래쪽: 벽지에 올라온 곰팡이와 물 자국 */
export const moldPaint = (stage: number): P => (c, w, h) => {
  wallpaperPaint(stage)(c, w, h);
  const r = rng(31);
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "rgba(96,84,52,0)");
  g.addColorStop(0.5, "rgba(96,84,52,.14)");
  g.addColorStop(1, "rgba(60,58,40,.5)");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 420 + stage * 190; i++) {
    const y = h - Math.pow(r(), 1.9) * h * 0.95;
    c.fillStyle = `rgba(30,36,28,${0.08 + r() * 0.26})`;
    c.beginPath();
    c.ellipse(r() * w, y, 0.8 + r() * r() * 7, 0.8 + r() * r() * 5, r() * 3, 0, 7);
    c.fill();
  }
};
/** 석고 천장판: 벌레 먹은 무늬, 누수 얼룩, 못 자국 */
const ceilingTex: P = (c, w, h) => {
  plaster([188, 186, 172], 41, 0.35)(c, w, h);
  const r = rng(42);
  for (let i = 0; i < 420; i++) {
    c.strokeStyle = `rgba(64,62,54,${0.25 + r() * 0.35})`;
    c.lineWidth = 0.8 + r() * 1.4;
    const [x, y, a] = [r() * w, r() * h, r() * 7];
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * r() * 7, y + Math.sin(a) * r() * 7);
    c.stroke();
  }
  for (const [x, y, q] of [[0.32, 0.3, 46], [0.44, 0.4, 28]] as const) {
    const g = c.createRadialGradient(x * w, y * h, q * 0.35, x * w, y * h, q);
    g.addColorStop(0, "rgba(140,104,50,.16)");
    g.addColorStop(0.82, "rgba(130,92,40,.36)");
    g.addColorStop(1, "rgba(130,92,40,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  c.fillStyle = "rgba(52,50,42,.75)";
  c.fillRect(0, 0, w, 2);
  c.fillRect(0, 0, 2, h);
  c.fillStyle = "rgba(255,255,245,.25)";
  c.fillRect(2, 2, w, 1.5);
};
/** 판을 댄 방문. 옆으로 90도 돌린 나뭇결, 파인 판 두 개, 때 탄 손잡이 둘레 */
const door: P = (c, w, h) => {
  c.save();
  c.translate(w, 0);
  c.rotate(Math.PI / 2);
  c.restore();
  wood([124, 84, 50], 51)(c, w, h);
  const panel = (y0: number, y1: number) => {
    const [x0, x1] = [w * 0.15, w * 0.85];
    for (const [i, col] of [[0, "rgba(20,10,4,.75)"], [3, "rgba(60,36,18,.6)"]] as const) {
      c.strokeStyle = col;
      c.lineWidth = 3;
      c.strokeRect(x0 + i, y0 + i, x1 - x0 - i * 2, y1 - y0 - i * 2);
    }
    c.strokeStyle = "rgba(220,170,110,.35)";
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(x0 + 7, y1 - 6);
    c.lineTo(x1 - 6, y1 - 6);
    c.lineTo(x1 - 6, y0 + 7);
    c.stroke();
    const g = c.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, "rgba(0,0,0,.28)");
    g.addColorStop(0.2, "rgba(0,0,0,.05)");
    g.addColorStop(1, "rgba(255,220,160,.05)");
    c.fillStyle = g;
    c.fillRect(x0 + 6, y0 + 6, x1 - x0 - 12, y1 - y0 - 12);
  };
  panel(h * 0.07, h * 0.44);
  panel(h * 0.54, h * 0.93);
  const g = c.createRadialGradient(w * 0.93, h * 0.5, 2, w * 0.93, h * 0.5, w * 0.24);
  g.addColorStop(0, "rgba(20,12,6,.45)");
  g.addColorStop(1, "rgba(20,12,6,0)");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  // 어릴 때 붙인 스티커를 뗀 자국
  c.fillStyle = "rgba(214,200,176,.4)";
  c.beginPath();
  c.moveTo(w * 0.36, h * 0.2);
  c.lineTo(w * 0.55, h * 0.19);
  c.lineTo(w * 0.53, h * 0.26);
  c.lineTo(w * 0.42, h * 0.27);
  c.fill();
};
/** 밍크 담요: 큰 꽃, 짧은 털 */
const blanket: P = aged((c, w, h) => {
  c.fillStyle = "#74161f";
  c.fillRect(0, 0, w, h);
  const bloom = (x: number, y: number, s: number, a0: number) => {
    for (let ring = 3; ring > 0; ring--)
      for (let i = 0; i < 6; i++) {
        const a = a0 + (i / 6) * Math.PI * 2 + ring * 0.5;
        const d = s * ring * 0.26;
        const g = c.createRadialGradient(x + Math.cos(a) * d, y + Math.sin(a) * d, 0, x + Math.cos(a) * d, y + Math.sin(a) * d, s * 0.4);
        g.addColorStop(0, ["#f0b8a8", "#d8767a", "#b8424e"][ring - 1]!);
        g.addColorStop(1, ["#d8767a", "#b03a48", "#86202c"][ring - 1]!);
        c.fillStyle = g;
        c.beginPath();
        c.ellipse(x + Math.cos(a) * d, y + Math.sin(a) * d, s * 0.36, s * 0.26, a, 0, 7);
        c.fill();
      }
    c.fillStyle = "#e6c06a";
    c.beginPath();
    c.arc(x, y, s * 0.13, 0, 7);
    c.fill();
  };
  const leaf = (x: number, y: number, a: number, s: number) => {
    c.fillStyle = "#3c5636";
    c.beginPath();
    c.ellipse(x, y, s, s * 0.34, a, 0, 7);
    c.fill();
    c.strokeStyle = "rgba(150,170,110,.5)";
    c.beginPath();
    c.moveTo(x - Math.cos(a) * s, y - Math.sin(a) * s);
    c.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s);
    c.stroke();
  };
  for (const [x, y, a] of [[0.12, 0.5, 0.4], [0.5, 0.1, 1.9], [0.66, 0.36, 2.6], [0.9, 0.62, 0.9], [0.38, 0.9, -0.5]] as const) leaf(x * w, y * h, a, w * 0.13);
  bloom(w * 0.3, h * 0.32, w * 0.3, 0.2);
  bloom(w * 0.78, h * 0.82, w * 0.24, 0.9);
}, 61, 1.5);
/** 비닐 옷장(비키니 옷장): 체크무늬, 접힌 자국, 지퍼 */
const wardrobe: P = (c, w, h) => {
  plastic([176, 188, 206], 71, 0.35)(c, w, h);
  for (let i = 0; i < w; i += w / 4) {
    c.fillStyle = "rgba(44,66,122,.4)";
    c.fillRect(i, 0, w / 9, h);
    c.fillRect(i + w / 6, 0, 1.5, h);
  }
  for (let i = 0; i < h; i += w / 4) {
    c.fillStyle = "rgba(44,66,122,.34)";
    c.fillRect(0, i, w, w / 9);
    c.fillRect(0, i + w / 6, w, 1.5);
  }
  // 비닐이 운 자국: 비스듬한 빛줄기와 그늘
  const r = rng(72);
  for (let i = 0; i < 16; i++) {
    const [x, y, l] = [r() * w, r() * h, 20 + r() * 60];
    const g = c.createLinearGradient(x, y, x + 9, y + 3);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.45, `rgba(255,255,255,${0.1 + r() * 0.16})`);
    g.addColorStop(0.6, `rgba(20,30,60,${0.1 + r() * 0.12})`);
    g.addColorStop(1, "rgba(20,30,60,0)");
    c.fillStyle = g;
    c.fillRect(x, y, 9, l);
  }
};
const wardrobeFront: P = (c, w, h) => {
  wardrobe(c, w, h);
  c.fillStyle = "#2a2e36";
  c.fillRect(w / 2 - 3, h * 0.03, 6, h * 0.9);
  c.fillStyle = "#c4c8ce";
  for (let y = h * 0.035; y < h * 0.92; y += 3) c.fillRect(w / 2 - 1.6, y, 3.2, 1.4);
  c.fillStyle = "#c8a848";
  c.fillRect(w / 2 - 3.4, h * 0.74, 6.8, 9);
};
const BOOKS: readonly (readonly [string, string, string])[] = [
  ["언어영역 기출", "#a83232", "#f4ecd0"], ["수리탐구 I", "#2a4c8c", "#ffffff"], ["외국어영역", "#2c6b46", "#f0e8c0"], ["수리탐구 II", "#c89028", "#201000"],
  ["99 배치표", "#4a4a52", "#e0e0e0"], ["졸업앨범", "#1c1c30", "#c8a850"], ["국사", "#7a4a24", "#f0e0c0"],
];
/** 책등이 보이는 책꽂이 한 칸. 둥근 책등, 해진 모서리, 삐딱하게 기댄 한 권 */
const books: P = aged((c, w, h) => {
  c.fillStyle = "#120c07";
  c.fillRect(0, 0, w, h);
  let x = w * 0.012;
  const bw0 = w / 7.35;
  BOOKS.forEach(([name, bg, fg], i) => {
    const bw = bw0 * (i % 3 === 1 ? 1.12 : i % 3 === 2 ? 0.9 : 1);
    const top = h * (0.05 + ((i * 5) % 11) * 0.011);
    c.save();
    if (i === 6) {
      c.translate(x, h);
      c.rotate(0.05);
      c.translate(-x, -h);
    }
    c.fillStyle = bg;
    c.fillRect(x, top, bw - 1.5, h - top);
    const g = c.createLinearGradient(x, 0, x + bw, 0);
    for (const [k, col] of [[0, "rgba(0,0,0,.55)"], [0.22, "rgba(255,255,255,.2)"], [0.5, "rgba(255,255,255,.02)"], [1, "rgba(0,0,0,.6)"]] as const) g.addColorStop(k, col);
    c.fillStyle = g;
    c.fillRect(x, top, bw - 1.5, h - top);
    c.fillStyle = fg;
    c.globalAlpha = 0.7;
    c.fillRect(x + 3, top + 7, bw - 8, 1.6);
    c.fillRect(x + 3, h - 15, bw - 8, 1.6);
    c.globalAlpha = 0.95;
    const px = Math.min(22, bw * 0.62);
    [...name.replace(/ /g, "")].slice(0, 6).forEach((ch, k) => {
      c.font = FONT(Math.round(px));
      c.textAlign = "center";
      c.textBaseline = "top";
      c.fillText(ch, x + bw / 2 - 1, top + 14 + k * px * 1.18);
    });
    c.restore();
    x += bw;
  });
}, 77, 1.2);
const beige: P = plastic([206, 198, 170], 81, 0.75);
/** 누렇게 변한 모니터 앞판 아래쪽: 전원 등, 조절 단추, 상표를 가린 이름표 */
const bezel: P = (c, w, h) => {
  beige(c, w, h);
  c.fillStyle = "rgba(70,60,34,.35)";
  c.fillRect(0, h * 0.86, w, 2);
  c.fillStyle = "#8a8064";
  c.fillRect(w * 0.06, h * 0.34, w * 0.18, h * 0.3);
  c.fillStyle = "#b8ae90";
  c.fillRect(w * 0.066, h * 0.38, w * 0.168, h * 0.22);
  for (let i = 0; i < 4; i++) {
    c.fillStyle = "rgba(60,52,30,.6)";
    c.fillRect(w * (0.62 + i * 0.05), h * 0.4, w * 0.032, h * 0.22);
    c.fillStyle = "#d4ccae";
    c.fillRect(w * (0.622 + i * 0.05), h * 0.4, w * 0.028, h * 0.17);
  }
  c.fillStyle = "#1d5a2a";
  c.fillRect(w * 0.9, h * 0.42, w * 0.026, h * 0.16);
  c.fillStyle = "#7dffa0";
  c.fillRect(w * 0.905, h * 0.45, w * 0.016, h * 0.1);
};
const vents: P = (c, w, h) => {
  beige(c, w, h);
  for (let y = h * 0.14; y < h * 0.86; y += h * 0.062) {
    c.fillStyle = "rgba(24,20,12,.88)";
    c.fillRect(w * 0.12, y, w * 0.76, h * 0.03);
    c.fillStyle = "rgba(255,250,226,.5)";
    c.fillRect(w * 0.12, y + h * 0.031, w * 0.76, h * 0.008);
  }
};
/** 누운 본체 앞면: 플로피와 시디 넣는 곳, 단추, 붙이다 만 홀로그램 스티커 */
const pcFront: P = (c, w, h) => {
  beige(c, w, h);
  const bay = (y: number, hh: number) => {
    c.fillStyle = "rgba(50,42,22,.55)";
    c.fillRect(w * 0.54, y, w * 0.4, hh);
    c.fillStyle = "#cdc4a4";
    c.fillRect(w * 0.545, y + 2, w * 0.39, hh - 4);
  };
  bay(h * 0.1, h * 0.36);
  bay(h * 0.54, h * 0.34);
  c.fillStyle = "#1c1910";
  c.fillRect(w * 0.57, h * 0.7, w * 0.27, h * 0.05);
  c.fillStyle = "#8c8468";
  c.fillRect(w * 0.87, h * 0.72, w * 0.045, h * 0.08);
  c.fillRect(w * 0.88, h * 0.33, w * 0.036, h * 0.06);
  c.fillStyle = "#40e060";
  c.fillRect(w * 0.57, h * 0.79, w * 0.014, h * 0.04);
  for (const [x, col] of [[0.07, "#ff5a3a"], [0.11, "#46e86a"]] as const) {
    c.fillStyle = col;
    c.fillRect(w * x, h * 0.2, w * 0.02, h * 0.06);
  }
  c.fillStyle = "rgba(50,42,22,.6)";
  c.beginPath();
  c.arc(w * 0.105, h * 0.62, h * 0.17, 0, 7);
  c.fill();
  c.fillStyle = "#c8bf9e";
  c.beginPath();
  c.arc(w * 0.105, h * 0.6, h * 0.145, 0, 7);
  c.fill();
  const g = c.createLinearGradient(w * 0.25, h * 0.2, w * 0.4, h * 0.8);
  ["#e8b8dc", "#b8d0f0", "#b8ecd0", "#f0e8a8", "#f0b8b0"].forEach((k, i) => g.addColorStop(i / 4, k));
  c.fillStyle = g;
  c.fillRect(w * 0.25, h * 0.24, w * 0.13, h * 0.42);
  c.fillStyle = "rgba(255,255,255,.7)";
  c.beginPath();
  c.moveTo(w * 0.38, h * 0.24);
  c.lineTo(w * 0.38, h * 0.42);
  c.lineTo(w * 0.345, h * 0.24);
  c.fill();
};
/** 자판. 글쇠마다 윗면이 밝고 아래로 그늘이 진다. 많이 누른 글쇠는 번들거린다 */
const keyboard: P = (c, w, h) => {
  plastic([150, 142, 116], 83, 0.6)(c, w, h);
  const r = rng(84);
  const kw = w / 22.5;
  const kh = h / 6.6;
  const key = (x: number, y: number, ww: number, dark: boolean) => {
    c.fillStyle = "rgba(24,20,10,.75)";
    c.fillRect(x, y, ww, kh);
    const v = (dark ? 172 : 214) + r() * 12;
    c.fillStyle = `rgb(${v},${v - 9},${v - 38})`;
    c.fillRect(x + 1, y + 0.6, ww - 2, kh - 3.4);
    c.fillStyle = "rgba(255,252,236,.4)";
    c.fillRect(x + 2, y + 1, ww - 4, 1.2);
    c.fillStyle = "rgba(30,26,40,.75)";
    c.fillRect(x + ww * 0.24, y + kh * 0.22, Math.min(4, ww * 0.3), 2.2);
  };
  for (let row = 0; row < 6; row++)
    for (let k = 0; k < 21; k++) {
      if (k === 15 || (row === 0 && k > 17)) continue;
      const x = kw * 0.75 + k * kw;
      const y = kh * 0.3 + row * kh;
      if (row === 5 && k >= 3 && k <= 9) {
        if (k === 3) key(x, y, kw * 6.6, false);
        continue;
      }
      key(x, y, kw * 0.93, row === 0 || k === 0 || k > 12);
    }
};
/** 야광별: 끝이 둥근 플라스틱 별 */
const star: P = (c, w, h) => {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const k = (i % 2 ? 0.22 : 0.46) * w;
    c.lineTo(w / 2 + Math.cos(a) * k, h / 2 + Math.sin(a) * k);
  }
  c.closePath();
  c.lineJoin = "round";
  c.lineWidth = w * 0.06;
  c.fillStyle = c.strokeStyle = "#dfe6c4";
  c.fill();
  c.stroke();
};

/** 창에 쓴 것: 내가 쓴 자국, 바깥에서 쓴 자국 */
export interface Written {
  own: string;
  other: string;
}
/** 창에 서린 김. level(0~1)만큼 덮이고, 손가락이 지나간 데는 뚫려 바깥이 보인다 */
export const fogPaint = (level: number, { own, other }: Written): P => (c, w, h) => {
  if (level <= 0) return;
  const r = rng(907);
  const spots = Array.from({ length: 70 }, () => [r() * w, r() * h, 0.6 + r() * 0.5] as const);
  // 가장자리와 아래에서부터 번진다
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2) {
      if (level < 1) {
        const edge = Math.min(x / w, 1 - x / w, 1 - y / h) * 2;
        let near = 1;
        for (const [sx, sy, k] of spots) near = Math.min(near, Math.hypot(x - sx, y - sy) / (w * 0.13 * k));
        if (edge * 0.6 + near * 0.4 > level) continue;
      }
      // 가로등이 비치는 위쪽이 밝고, 군데군데 얼룩진다
      const v = Math.round(118 + (1 - y / h) * 58 + Math.sin(x * 0.021 + Math.sin(y * 0.03) * 2) * 9 + r() * 14);
      c.fillStyle = `rgb(${v},${v},${v - 2})`;
      c.fillRect(x, y, 2, 2);
    }
  c.globalCompositeOperation = "destination-out";
  finger(c, own, w, h * 0.34, h * 0.36, false);
  finger(c, other, w, h * 0.74, h * 0.3, true);
};
/** 손가락 굵기로 한 자씩 삐뚤게. back이면 바깥에서 쓴 것이라 뒤집혀 보인다 */
function finger(c: CanvasRenderingContext2D, text: string, w: number, y: number, size: number, back: boolean) {
  const all = Array.from(text);
  if (!all.length) return;
  const step = Math.min(size * 1.05, (w * 0.84) / all.length);
  const px = Math.min(size, step);
  const r = rng(back ? 919 : 911);
  c.save();
  c.translate(w / 2, y);
  if (back) c.scale(-1, 1);
  c.font = FONT(Math.round(px));
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineJoin = c.lineCap = "round";
  c.lineWidth = Math.max(1.5, px * 0.05);
  all.forEach((ch, i) => {
    c.save();
    c.translate((i - (all.length - 1) / 2) * step, (r() - 0.5) * px * 0.16);
    c.rotate((r() - 0.5) * 0.16);
    c.fillText(ch, 0, 0);
    c.strokeText(ch, 0, 0);
    // 물방울이 흘러내린 줄
    if (r() < 0.45) c.fillRect((r() - 0.5) * px * 0.5, px * 0.3, 2, px * (0.3 + r() * 0.5));
    c.restore();
  });
  c.restore();
}

/** 전화기 윗면: 숫자판, 메모 칸 */
const phone: P = (c, w, h) => {
  plastic([158, 36, 34], 91, 0.1)(c, w, h);
  const labels = "123456789*0#";
  for (let i = 0; i < 12; i++) {
    const x = w * (0.2 + (i % 3) * 0.2);
    const y = h * (0.42 + Math.floor(i / 3) * 0.13);
    c.fillStyle = "rgba(30,0,0,.6)";
    c.fillRect(x - 1, y - 1, w * 0.15 + 2, h * 0.095 + 3);
    c.fillStyle = "#e6dfcc";
    c.fillRect(x, y, w * 0.15, h * 0.09);
    c.font = FONT(16);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#33302a";
    c.fillText(labels[i]!, x + w * 0.075, y + h * 0.048);
  }
  c.fillStyle = "#e8e2d0";
  c.fillRect(w * 0.12, h * 0.94, w * 0.6, h * 0.035);
};
/** 달력 한 장. 요일은 그 달 실제 요일 (1999년 12월 1일은 수요일, 1997년 12월 1일은 월요일) */
export function calendarPaint(year: 1997 | 1999, today: number): P {
  return aged((c, w, h) => {
    plaster([236, 230, 212], 101, 0.25)(c, w, h);
    const u = w / 256;
    // 위쪽 그림: 겨울 산과 언 호수
    const top = h * 0.36;
    const sky = c.createLinearGradient(0, 0, 0, top);
    sky.addColorStop(0, "#46698c");
    sky.addColorStop(1, "#c8c4b4");
    c.fillStyle = sky;
    c.fillRect(0, 0, w, top);
    const ridge = (y0: number, amp: number, col: string, seed: number) => {
      const r = rng(seed);
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(0, top);
      for (let x = 0; x <= w; x += 12 * u) c.lineTo(x, y0 - r() * amp - Math.sin((x / w) * Math.PI) * amp * 0.8);
      c.lineTo(w, top);
      c.fill();
    };
    ridge(top * 0.62, top * 0.24, "#8a98a4", 3);
    ridge(top * 0.8, top * 0.18, "#4e6270", 5);
    c.fillStyle = "#b4bec0";
    c.fillRect(0, top * 0.82, w, top * 0.18);
    text(c, `${year}`, 12 * u, top + 6 * u, "#4a4a4a", 16 * u);
    text(c, "12월", w / 2 - 32 * u, top + 3 * u, "#1c1c1c", 32 * u);
    const first = year === 1999 ? 3 : 1;
    const cw = (w - 16 * u) / 7;
    for (let d = 1; d <= 31; d++) {
      const i = first + d - 1;
      const x = 10 * u + (i % 7) * cw;
      const y = top + 40 * u + Math.floor(i / 7) * 23 * u;
      text(c, `${d}`, x, y, i % 7 === 0 ? "#b83030" : "#2a2a2a", 16 * u);
      if (d < today) {
        c.strokeStyle = "rgba(30,44,130,.72)";
        c.lineWidth = 2 * u;
        c.beginPath();
        c.moveTo(x - 2 * u, y + 1 * u);
        c.lineTo(x + 20 * u, y + 15 * u);
        c.stroke();
      }
      if (year === 1997 && d === 21) {
        c.strokeStyle = "#c02020";
        c.lineWidth = 2.6 * u;
        c.beginPath();
        c.ellipse(x + 8 * u, y + 8 * u, 15 * u, 11 * u, -0.2, 0.3, 6.9);
        c.stroke();
      }
    }
  }, 101, 0.7);
}
/** 벽에 붙인 연습장 종이. 줄, 스프링 구멍, 누런 테이프 */
export function memoPaint(lines: readonly { text: string; done: boolean }[]): P {
  return aged((c, w, h) => {
    plaster([232, 226, 196], 111, 0.3)(c, w, h);
    c.fillStyle = "rgba(96,120,170,.42)";
    for (let y = 44; y < h; y += 33) c.fillRect(0, y, w, 1.4);
    c.fillStyle = "rgba(190,70,70,.4)";
    c.fillRect(22, 0, 1.4, h);
    lines.slice(0, 6).forEach((l, i) => {
      const y = 16 + i * 33;
      c.save();
      c.translate(30, y);
      c.rotate((((i * 37) % 5) - 2) * 0.008);
      text(c, l.text, 0, 0, "#22305e", 26);
      if (l.done) {
        c.strokeStyle = "#22305e";
        c.lineWidth = 2.4;
        c.beginPath();
        c.moveTo(-4, 15);
        c.quadraticCurveTo(50, 9 + (i % 2) * 6, [...l.text].length * 25 + 4, 14);
        c.stroke();
      }
      c.restore();
    });
    c.fillStyle = "rgba(206,186,120,.72)";
    c.fillRect(w / 2 - 28, 0, 56, 15);
  }, 111, 0.8);
}
/** 모의고사 답안지. answers는 문제마다 칠한 번호(1~5), 빈칸은 0. 사인펜은 칸을 조금씩 벗어난다 */
export function sheetPaint(answers: readonly number[]): P {
  return (c, w, h) => {
    plaster([240, 234, 220], 141, 0.25)(c, w, h);
    const pink = "#c8607a";
    const row = (h - 60) / 20;
    c.fillStyle = "rgba(214,120,144,.16)";
    for (let i = 0; i < 20; i += 2) c.fillRect(8, 52 + i * row, w - 16, row);
    c.strokeStyle = pink;
    c.lineWidth = 1.5;
    c.strokeRect(8, 8, w - 16, h - 16);
    c.strokeRect(8, 8, w - 16, 44);
    c.fillStyle = "#1c1a1e";
    for (let i = 0; i < 20; i++) c.fillRect(1, 52 + (i + 0.3) * row, 5, row * 0.4); // 기계가 읽는 표시
    text(c, "답 안 지", w / 2 - 32, 22, pink, 16);
    const r = rng(142);
    answers.forEach((a, i) => {
      const y = 52 + (i + 0.5) * row;
      text(c, String(i + 1), i < 9 ? 24 : 16, y - 8, pink, 16);
      for (let k = 1; k <= 5; k++) {
        const x = 36 + k * 25;
        c.strokeStyle = pink;
        c.lineWidth = 1.2;
        c.beginPath();
        c.ellipse(x, y, 8, 5, 0, 0, 7);
        c.stroke();
        const [dx, dy, tilt] = [r() - 0.5, r() - 0.5, r() - 0.5];
        if (k !== a) continue;
        c.fillStyle = "#17161c";
        c.beginPath();
        c.ellipse(x + dx * 2, y + dy * 1.6, 9.5, 6.2, tilt * 0.3, 0, 7);
        c.fill();
      }
    });
  };
}
/** 모의고사 한 쪽: 두 단, 읽히지 않는 문제, 도형 하나. 중간부터는 손댄 자국이 없다 */
const examPage = (seed: number, worked: boolean): P => aged((c, w, h) => {
  plaster([222, 214, 190], seed, 0.3)(c, w, h);
  const r = rng(seed + 1);
  c.fillStyle = "rgba(40,38,44,.75)";
  c.fillRect(w * 0.08, h * 0.07, w * 0.84, 2);
  c.fillRect(w * 0.5, h * 0.09, 1, h * 0.84);
  for (const x0 of [w * 0.08, w * 0.54])
    for (let y = h * 0.13; y < h * 0.88; ) {
      const lines = 2 + Math.floor(r() * 3);
      for (let i = 0; i < lines; i++, y += 7) {
        const end = x0 + w * (i === lines - 1 ? 0.12 + r() * 0.2 : 0.36);
        for (let x = x0 + (i ? 6 : 0); x < end; ) {
          const n = 4 + r() * 9;
          c.fillRect(x, y, Math.min(n, end - x), 3);
          x += n + 3;
        }
      }
      if (r() < 0.4 && y < h * 0.7) {
        c.strokeStyle = "rgba(40,38,44,.7)";
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(x0 + 14, y + 30);
        c.lineTo(x0 + 34, y + 4);
        c.lineTo(x0 + 62, y + 30);
        c.closePath();
        c.stroke();
        y += 34;
      }
      if (worked) {
        c.strokeStyle = "rgba(34,48,120,.7)";
        c.lineWidth = 1.3;
        c.beginPath();
        for (let x = x0 + 6; x < x0 + w * 0.3; x += 4) c.lineTo(x, y + 5 + (r() - 0.5) * 7);
        c.stroke();
      }
      y += 16;
    }
}, seed, 0.7);
/** 단서를 적어 붙인 쪽지 (글씨는 읽히지 않는 휘갈긴 줄) */
const slip: P = aged((c, w, h) => {
  plaster([226, 214, 160], 121, 0.3)(c, w, h);
  const r = rng(122);
  c.strokeStyle = "rgba(34,42,96,.82)";
  c.lineWidth = w * 0.012;
  for (let y = h * 0.26; y < h * 0.86; y += h * 0.125) {
    const end = w * (0.5 + r() * 0.4);
    c.beginPath();
    for (let x = w * 0.1; x < end; x += w * 0.022) c.lineTo(x, y + (r() - 0.5) * h * 0.06);
    c.stroke();
  }
  c.fillStyle = "rgba(200,184,128,.85)";
  c.fillRect(w * 0.36, 0, w * 0.28, h * 0.1);
}, 121, 1);
/** 천문대 포스터: 은하수, 접힌 자국, 해진 모서리 */
const poster: P = aged((c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#0a0c18");
  g.addColorStop(0.62, "#1c2744");
  g.addColorStop(0.74, "#4a4a5c");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  const r = rng(132);
  for (let i = 0; i < 1500; i++) {
    const k = r();
    const band = i % 3 ? (r() + r() + r() - 1.5) * 0.17 : r() - 0.5;
    const [x, y] = [k * w, h * (0.62 - k * 0.5 + band)];
    if (y > h * 0.7) continue;
    c.fillStyle = `rgba(${210 + r() * 45},${214 + r() * 36},255,${0.12 + r() * r() * 0.8})`;
    const q = r() > 0.97 ? 2 : 0.9;
    c.fillRect(x, y, q, q);
  }
  // 산등성이와 천문대 지붕
  c.fillStyle = "#06070c";
  c.beginPath();
  c.moveTo(0, h * 0.72);
  c.quadraticCurveTo(w * 0.35, h * 0.62, w, h * 0.71);
  c.lineTo(w, h * 0.76);
  c.lineTo(0, h * 0.76);
  c.fill();
  c.beginPath();
  c.arc(w * 0.62, h * 0.665, w * 0.075, Math.PI, 0);
  c.fill();
  c.fillRect(w * 0.545, h * 0.66, w * 0.15, h * 0.03);
  c.fillStyle = "#d8d2be";
  c.fillRect(0, h * 0.76, w, h * 0.24);
  text(c, "2000", w * 0.09, h * 0.785, "#1c2540", 48);
  text(c, "새 천년 새벽 관측회", w * 0.09, h * 0.92, "#40465c", 13);
  c.fillStyle = "rgba(255,255,255,.2)";
  c.fillRect(0, h * 0.498, w, 1.4);
  c.fillRect(w * 0.498, 0, 1.2, h);
  c.fillStyle = "rgba(0,0,0,.25)";
  c.fillRect(0, h * 0.504, w, 1.6);
}, 131, 1.2);
/** 온돌 조절기 */
export function boilerPaint(on: boolean): P {
  return (c, w, h) => {
    plastic([216, 212, 198], 141, 0.5)(c, w, h);
    text(c, "난 방", w * 0.1, h * 0.08, "#4a4a46", 32);
    c.fillStyle = "rgba(40,36,24,.6)";
    c.fillRect(w * 0.09, h * 0.42, w * 0.52, h * 0.44);
    c.fillStyle = on ? "#1c3010" : "#20261a";
    c.fillRect(w * 0.105, h * 0.45, w * 0.49, h * 0.38);
    text(c, on ? "24" : "11", w * 0.18, h * 0.47, on ? "#a8ff68" : "#56784a", 48);
    c.fillStyle = "rgba(40,36,24,.5)";
    c.beginPath();
    c.arc(w * 0.8, h * 0.66, w * 0.105, 0, 7);
    c.fill();
    c.fillStyle = "#d8d2be";
    c.beginPath();
    c.arc(w * 0.8, h * 0.645, w * 0.09, 0, 7);
    c.fill();
    c.fillStyle = on ? "#ff7038" : "#5c3024";
    c.fillRect(w * 0.77, h * 0.2, w * 0.06, h * 0.06);
  };
}
/** 컵라면 옆면 (한 바퀴) */
const ramen: P = aged((c, w, h) => {
  c.fillStyle = "#ece4d0";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#c42a18";
  c.fillRect(0, h * 0.2, w, h * 0.56);
  c.fillStyle = "#f0b83c";
  c.fillRect(0, h * 0.76, w, h * 0.05);
  for (const x of [0.02, 0.52]) {
    text(c, "반지라면", w * x, h * 0.3, "#fff0b8", 48);
    text(c, "얼큰한 큰컵", w * x, h * 0.6, "#ffd880", 16);
  }
}, 151, 0.5);
const broth: P = (c, w, h) => {
  c.fillStyle = "#a8481c";
  c.fillRect(0, 0, w, h);
  const r = rng(161);
  for (let i = 0; i < 30; i++) {
    c.strokeStyle = i % 2 ? "#ecca80" : "#d8ac5c";
    c.lineWidth = 6;
    c.beginPath();
    const [x, y] = [r() * w, r() * h];
    c.moveTo(x, y);
    for (let k = 0; k < 5; k++) c.quadraticCurveTo(x + r() * 90 - 45, y + r() * 90 - 45, x + r() * 90 - 45, y + r() * 90 - 45);
    c.stroke();
  }
  for (let i = 0; i < 26; i++) {
    c.fillStyle = ["#4c8a3a", "#d85a28", "#f0c040"][i % 3]!;
    c.fillRect(r() * w, r() * h, 9, 6);
  }
};
const cassette: P = aged((c, w, h) => {
  c.fillStyle = "#222228";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#e8e0c4";
  c.fillRect(w * 0.06, h * 0.08, w * 0.88, h * 0.66);
  c.fillStyle = "#b84a3a";
  c.fillRect(w * 0.06, h * 0.64, w * 0.88, h * 0.05);
  text(c, "쌤 곡", w * 0.24, h * 0.1, "#22305e", 44);
  c.fillStyle = "#18181c";
  c.fillRect(w * 0.22, h * 0.44, w * 0.56, h * 0.2);
  for (const x of [0.32, 0.68]) {
    c.fillStyle = "#e8e8e8";
    c.beginPath();
    c.arc(w * x, h * 0.54, h * 0.075, 0, 7);
    c.fill();
    c.fillStyle = "#222228";
    c.beginPath();
    c.arc(w * x, h * 0.54, h * 0.035, 0, 7);
    c.fill();
  }
}, 162, 0.6);
/** 카세트 겸용 라디오 앞면 */
export const radioPaint = (on: boolean): P => aged((c, w, h) => {
  plastic([74, 76, 84], 171, 0.1)(c, w, h);
  for (const cx of [0.19, 0.81]) {
    const g = c.createRadialGradient(w * cx, h * 0.58, 2, w * cx, h * 0.58, h * 0.33);
    g.addColorStop(0, "#3a3c42");
    g.addColorStop(0.3, "#131316");
    g.addColorStop(0.94, "#222226");
    g.addColorStop(1, "#9a9ea6");
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(w * cx, h * 0.58, w * 0.15, h * 0.33, 0, 0, 7);
    c.fill();
    c.fillStyle = "rgba(150,154,164,.3)";
    for (let y = 0.3; y < 0.88; y += 0.035) c.fillRect(w * (cx - 0.13), h * y, w * 0.26, 1);
  }
  c.fillStyle = "#a4a8b0";
  c.fillRect(w * 0.36, h * 0.3, w * 0.28, h * 0.42);
  c.fillStyle = "#0e0f12";
  c.fillRect(w * 0.38, h * 0.34, w * 0.24, h * 0.3);
  c.fillStyle = "rgba(200,220,255,.16)";
  c.fillRect(w * 0.38, h * 0.34, w * 0.1, h * 0.3);
  // 켜면 눈금 뒤에 불이 들어온다
  c.fillStyle = on ? "#ffc860" : "#d8d2b8";
  c.fillRect(w * 0.06, h * 0.07, w * 0.88, h * 0.12);
  c.fillStyle = "#403c30";
  for (let i = 0; i < 24; i++) c.fillRect(w * (0.09 + i * 0.034), h * 0.09, 1.2, h * (i % 4 ? 0.03 : 0.06));
  c.fillStyle = "#c83028";
  c.fillRect(w * 0.47, h * 0.06, 2.4, h * 0.14);
  for (let i = 0; i < 5; i++) {
    c.fillStyle = i === 4 ? "#a83028" : "#c4c8ce";
    c.fillRect(w * (0.365 + i * 0.056), h * 0.79, w * 0.047, h * 0.1);
  }
}, 171, 0.8);
/** 창밖: 가로등 받은 옆집 담벼락 */
const alley: P = (c, w, h) => {
  bricks([150, 74, 48], 181, 12)(c, w, h);
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "rgba(8,6,12,.82)");
  g.addColorStop(0.7, "rgba(60,28,10,.1)");
  g.addColorStop(1, "rgba(255,176,90,.16)");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
};
/** 두꺼운 남색 커튼: 주름은 면으로 만들고 여기는 천과 바랜 줄만 */
const curtain: P = (c, w, h) => {
  fabric([64, 76, 124], 191, 0.8)(c, w, h);
  c.fillStyle = "rgba(200,190,170,.08)";
  c.fillRect(0, 0, w * 0.2, h);
};
const snow = snowfall(205, 0.4);
const concrete = rough([112, 108, 102], 201);
const chair = fabric([52, 54, 66], 211, 1);
const metal: P = plastic([140, 142, 148], 221, 0.1);
const cloth = fabric([206, 204, 198], 231, 0.7);
const linen = fabric([216, 208, 184], 232, 0.4);
const lampTube: P = (c, w, h) => {
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, w, h);
};

/** 모니터에 보이는 글자 (멀리서도 새 글이 올라오는 게 보인다) */
export const SCREEN_COLS = 32;
export const SCREEN_ROWS = 10;
export function screenPaint(title: string, lines: readonly string[], cursor: boolean): Paint {
  return (c, w, h) => {
    c.fillStyle = "#0000a8";
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#a8a8a8";
    c.fillRect(0, 0, w, 17);
    text(c, title, 4, 1, "#000000", 16);
    lines.slice(-SCREEN_ROWS).forEach((l, i) => text(c, l, 4, 20 + i * 16, l.startsWith("***") ? "#ffff55" : "#e0e0e0", 16));
    if (cursor) {
      c.fillStyle = "#e0e0e0";
      c.fillRect(4, h - 14, 8, 12);
    }
  };
}

export type RoomTiles = ReturnType<typeof paintRoom>;

export function paintRoom(a: Atlas) {
  const t = (p: P, w = 256, h = 256): Tile => a.add(w, h, p);
  return {
    screen: t(screenPaint("누리넷", [], true), 256, 192),
    books: t(books, 256, 224),
    calendar: t(calendarPaint(1999, 27)),
    memo: t(memoPaint([]), 256, 216),
    wardrobe: t(wardrobe),
    wardrobeFront: t(wardrobeFront),
    door: t(door),
    poster: t(poster, 200, 256),
    floor: t(jangpan),
    wall: t(wallpaperPaint(1)),
    mold: t(moldPaint(1)),
    ceiling: t(ceilingTex),
    blanket: t(blanket),
    desk: t(wood([128, 90, 56], 301)),
    dark: t(wood([62, 42, 27], 311)),
    beige: t(beige),
    bezel: t(bezel, 256, 40),
    vents: t(vents),
    pc: t(pcFront, 256, 74),
    keyboard: t(keyboard, 256, 80),
    phone: t(phone, 200, 256),
    slip: t(slip),
    sheet: t(sheetPaint([]), 192, 384),
    examLeft: t(examPage(151, true), 192, 256),
    examRight: t(examPage(161, false), 192, 256),
    boiler: t(boilerPaint(false), 256, 192),
    ramen: t(ramen, 256, 128),
    broth: t(broth),
    cassette: t(cassette, 256, 160),
    radio: t(radioPaint(false), 256, 110),
    alley: t(alley),
    curtain: t(curtain),
    snow: t(snow),
    concrete: t(concrete),
    chair: t(chair),
    metal: t(metal),
    cloth: t(cloth),
    linen: t(linen),
    fruit: t(plastic([226, 122, 34], 251, 0.2)),
    light: t(lampTube, 8, 8),
    star: t(star, 64, 64),
    fog: t(fogPaint(0, { own: "", other: "" }), 512, 266),
  };
}
