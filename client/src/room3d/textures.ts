// 방에 쓰는 저해상도 텍스처. 전부 코드로 칠한다 (AI_TELLS.md: 사람이 사진 텍스처로 바꿀 수 있다).
// 실제 상표는 쓰지 않는다. 글자는 게임 글꼴(NeoDunggeunmo)로 찍어 읽히게 한다.
import { Atlas, rng, type Paint, type Tile } from "./engine";

type C2 = CanvasRenderingContext2D;
type RGB = readonly [number, number, number];
const css = ([r, g, b]: RGB, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const FONT = (px: number) => `${px}px "NeoDunggeunmo", monospace`;

/** 바탕색에 픽셀 얼룩을 섞는다. 깨끗한 면은 만들지 않는다 */
function grime(c: C2, w: number, h: number, base: RGB, spread: number, seed: number, step = 1) {
  const r = rng(seed);
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step) {
      const k = (r() - 0.5) * spread;
      c.fillStyle = css([base[0] + k, base[1] + k, base[2] + k]);
      c.fillRect(x, y, step, step);
    }
}
function stains(c: C2, w: number, h: number, color: string, n: number, seed: number, max = 10) {
  const r = rng(seed);
  c.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const s = 1 + r() * max;
    c.fillRect((r() * w) | 0, (r() * h) | 0, s | 0, (1 + r() * s) | 0);
  }
}
function text(c: C2, s: string, x: number, y: number, color: string, px = 16) {
  c.font = FONT(px);
  c.textBaseline = "top";
  c.fillStyle = color;
  c.fillText(s, x, y);
}

const flat = (base: RGB, spread = 10, seed = 1): Paint => (c, w, h) => grime(c, w, h, base, spread, seed);

/** 누런 비닐 장판: 나뭇결 흉내 줄눈, 눌린 자국 */
const jangpan: Paint = (c, w, h) => {
  grime(c, w, h, [168, 124, 62], 16, 11);
  const r = rng(12);
  for (let y = 0; y < h; y += 16) {
    c.fillStyle = "rgba(92,58,22,.55)";
    c.fillRect(0, y, w, 1);
    c.fillRect(((r() * w) / 8 | 0) * 8, y, 1, 16);
    for (let i = 0; i < 9; i++) {
      c.fillStyle = `rgba(110,72,30,${0.12 + r() * 0.2})`;
      c.fillRect((r() * w) | 0, y + 2 + ((r() * 12) | 0), 8 + r() * 26, 1);
    }
  }
  stains(c, w, h, "rgba(70,44,20,.25)", 10, 13, 8);
};

/** 색 바랜 꽃무늬 벽지. 세로줄에 작은 꽃 */
const wallpaper: Paint = (c, w, h) => {
  grime(c, w, h, [186, 178, 150], 8, 21);
  for (let x = 0; x < w; x += 32) {
    c.fillStyle = "rgba(150,140,112,.7)";
    c.fillRect(x, 0, 2, h);
    c.fillRect(x + 4, 0, 1, h);
  }
  const flower = (x: number, y: number) => {
    c.fillStyle = "#a8766c";
    c.fillRect(x - 2, y, 5, 1);
    c.fillRect(x, y - 2, 1, 5);
    c.fillRect(x - 1, y - 1, 3, 3);
    c.fillStyle = "#d8c89c";
    c.fillRect(x, y, 1, 1);
    c.fillStyle = "#7d8a66";
    c.fillRect(x + 1, y + 3, 1, 5);
    c.fillRect(x + 2, y + 5, 3, 1);
    c.fillRect(x - 2, y + 6, 3, 1);
  };
  for (let y = 10; y < h; y += 32) {
    flower(18, y);
    flower(50, (y + 16) % h);
  }
  stains(c, w, h, "rgba(110,92,56,.12)", 14, 22, 12);
};
/** 반지하 벽 아래쪽: 벽지에 올라온 곰팡이 */
const wallMold: Paint = (c, w, h) => {
  wallpaper(c, w, h);
  const r = rng(31);
  for (let i = 0; i < 260; i++) {
    const y = h - Math.pow(r(), 2.2) * h;
    c.fillStyle = `rgba(38,44,34,${0.15 + r() * 0.4})`;
    const s = 1 + ((r() * 3) | 0);
    c.fillRect((r() * w) | 0, y | 0, s, s);
  }
};
const ceilingTex: Paint = (c, w, h) => {
  grime(c, w, h, [176, 176, 166], 10, 41);
  stains(c, w, h, "rgba(60,60,54,.6)", 110, 42, 2);
  c.fillStyle = "#6e6e66";
  c.fillRect(0, 0, w, 1);
  c.fillRect(0, 0, 1, h);
  c.fillStyle = "rgba(130,98,50,.25)";
  c.fillRect(30, 12, 22, 16);
  c.fillRect(34, 8, 12, 24);
};
const wood = (base: RGB, seed: number): Paint => (c, w, h) => {
  grime(c, w, h, base, 10, seed);
  const r = rng(seed + 1);
  for (let i = 0; i < 26; i++) {
    c.fillStyle = `rgba(20,10,4,${0.08 + r() * 0.18})`;
    c.fillRect(0, (r() * h) | 0, w, 1);
  }
};
const door: Paint = (c, w, h) => {
  wood([108, 78, 50], 51)(c, w, h);
  c.strokeStyle = "rgba(40,24,12,.9)";
  c.lineWidth = 2;
  c.strokeRect(9, 10, w - 18, h * 0.4);
  c.strokeRect(9, h * 0.52, w - 18, h * 0.38);
  c.fillStyle = "#c4b070";
  c.fillRect(w - 9, h * 0.5, 5, 5);
  // 어릴 때 붙인 스티커를 뗀 자국
  c.fillStyle = "rgba(210,200,180,.35)";
  c.fillRect(22, 40, 12, 9);
};
/** 밍크 담요: 큰 꽃 */
const blanket: Paint = (c, w, h) => {
  grime(c, w, h, [122, 26, 38], 14, 61);
  const petal = (x: number, y: number, s: number) => {
    c.fillStyle = "#c46a72";
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) c.fillRect(x + dx * s - s / 2, y + dy * s - s / 2, s * 1.2, s * 1.2);
    c.fillStyle = "#e4c06a";
    c.fillRect(x - s / 3, y - s / 3, s * 0.8, s * 0.8);
    c.fillStyle = "#3e5a34";
    c.fillRect(x + s * 1.5, y + s, s, s / 2);
  };
  petal(20, 22, 9);
  petal(48, 46, 7);
  c.strokeStyle = "#d8b45a";
  c.strokeRect(2.5, 2.5, w - 5, h - 5);
};
/** 비닐 옷장(비키니 옷장): 체크무늬에 지퍼 */
const wardrobe: Paint = (c, w, h) => {
  c.fillStyle = "#8c9cb0";
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < w; i += 16) {
    c.fillStyle = "rgba(40,60,110,.45)";
    c.fillRect(i, 0, 6, h);
    c.fillRect(0, i, w, 6);
    c.fillRect(0, i + w, w, 6);
  }
  c.fillStyle = "#30343c";
  c.fillRect(w / 2 - 1, 4, 2, h - 14);
  c.fillStyle = "#d8d8d8";
  for (let y = 5; y < h - 12; y += 3) c.fillRect(w / 2 - 1, y, 2, 1);
  c.fillStyle = "#c0a040";
  c.fillRect(w / 2 - 2, h - 34, 4, 7);
  stains(c, w, h, "rgba(255,255,255,.12)", 20, 71, 14);
};
const BOOKS: readonly (readonly [string, string, string])[] = [
  ["언어영역 기출", "#a83232", "#f4ecd0"], ["수리탐구 I", "#2a4c8c", "#ffffff"], ["외국어영역", "#2c6b46", "#f0e8c0"], ["수리탐구 II", "#c89028", "#201000"],
  ["99 배치표", "#4a4a52", "#e0e0e0"], ["졸업앨범", "#1c1c30", "#c8a850"], ["국사", "#7a4a24", "#f0e0c0"],
];
/** 책등이 보이는 책꽂이 한 칸 */
const books: Paint = (c, w, h) => {
  c.fillStyle = "#1a120a";
  c.fillRect(0, 0, w, h);
  let x = 2;
  BOOKS.forEach(([name, bg, fg], i) => {
    const bw = i % 3 === 1 ? 20 : 17;
    const top = 4 + ((i * 5) % 11);
    c.fillStyle = bg;
    c.fillRect(x, top, bw - 1, h - top - 2);
    c.fillStyle = "rgba(255,255,255,.14)";
    c.fillRect(x, top, 1, h - top - 2);
    [...name.replace(/ /g, "")].slice(0, 6).forEach((ch, k) => text(c, ch, x + (bw - 13) / 2, top + 4 + k * 15, fg, 13));
    x += bw;
  });
};
const PLASTIC: RGB = [196, 188, 160];
const beige: Paint = flat(PLASTIC, 9, 81);
/** 누렇게 변한 모니터 앞판: 전원 등과 상표 없는 이름표 */
const bezel: Paint = (c, w, h) => {
  beige(c, w, h);
  c.fillStyle = "rgba(90,80,50,.35)";
  c.fillRect(0, h - 3, w, 1);
  c.fillStyle = "#40e060";
  c.fillRect(w - 10, h - 8, 4, 2);
  c.fillStyle = "#8a8470";
  c.fillRect(6, h - 8, 18, 3);
};
const vents: Paint = (c, w, h) => {
  beige(c, w, h);
  c.fillStyle = "rgba(40,36,24,.75)";
  for (let y = 6; y < h - 6; y += 5) c.fillRect(6, y, w - 12, 2);
};
/** 누운 본체 앞면: 플로피 넣는 곳, 버튼 */
const pcFront: Paint = (c, w, h) => {
  beige(c, w, h);
  c.fillStyle = "#6e6854";
  c.strokeStyle = "#8a8268";
  c.strokeRect(w - 46.5, 4.5, 40, 10);
  c.fillRect(w - 43, 9, 34, 2);
  c.strokeRect(w - 46.5, 17.5, 40, 9);
  c.fillRect(w - 14, 22, 5, 2);
  c.fillStyle = "#c83030";
  c.fillRect(10, 9, 3, 2);
  c.fillStyle = "#40e060";
  c.fillRect(16, 9, 3, 2);
  c.fillStyle = "#a49c80";
  c.fillRect(9, 16, 9, 9);
  // 붙이다 만 홀로그램 스티커
  ["#d8b8e8", "#b8e8d8", "#e8e0a8"].forEach((k, i) => {
    c.fillStyle = k;
    c.fillRect(28, 8 + i * 4, 14, 4);
  });
};
const keyboard: Paint = (c, w, h) => {
  beige(c, w, h);
  c.fillStyle = "#7c755c";
  c.fillRect(2, 2, w - 4, h - 4);
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 20; x++) {
      if (y === 4 && x > 4 && x < 11) continue;
      c.fillStyle = x > 13 || y === 0 ? "#b8b094" : "#dcd4b8";
      c.fillRect(4 + x * 6, 4 + y * 5, 5, 4);
    }
  c.fillStyle = "#dcd4b8";
  c.fillRect(34, 24, 36, 4);
};
const phone: Paint = (c, w, h) => {
  grime(c, w, h, [150, 44, 40], 10, 91);
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 3; x++) {
      c.fillStyle = "#e8e0d0";
      c.fillRect(11 + x * 9, 26 + y * 8, 6, 5);
    }
  c.fillStyle = "#e8e0d0";
  c.fillRect(8, 60, 30, 1);
};
/** 달력 한 장. 요일은 그 달 실제 요일 (1999년 12월 1일은 수요일, 1997년 12월 1일은 월요일) */
export function calendarPaint(year: 1997 | 1999, today: number): Paint {
  return (c, w, h) => {
    grime(c, w, h, [226, 220, 202], 6, 101);
    c.fillStyle = "#3a5a78";
    c.fillRect(0, 0, w, 30);
    c.fillStyle = "#6e8a9c";
    c.fillRect(0, 18, 40, 12);
    c.fillRect(70, 14, w - 70, 16);
    text(c, `${year}`, 5, 33, "#303030", 13);
    text(c, "12월", w / 2 - 16, 32, "#202020", 16);
    const first = year === 1999 ? 3 : 1;
    for (let d = 1; d <= 31; d++) {
      const i = first + d - 1;
      const x = 5 + (i % 7) * 17;
      const y = 52 + Math.floor(i / 7) * 12;
      text(c, `${d}`, x, y, i % 7 === 0 ? "#b83030" : "#303030", 11);
      if (d < today) {
        c.fillStyle = "rgba(30,40,120,.75)";
        for (let k = 0; k < 9; k++) c.fillRect(x + k, y + 1 + k, 2, 1);
      }
      if (year === 1997 && d === 21) {
        c.strokeStyle = "#c02020";
        c.lineWidth = 1.5;
        c.strokeRect(x - 2.5, y - 0.5, 15, 12);
      }
    }
  };
}
/** 벽에 붙인 연습장 종이 */
export function memoPaint(lines: readonly { text: string; done: boolean }[]): Paint {
  return (c, w, h) => {
    grime(c, w, h, [222, 214, 180], 6, 111);
    c.fillStyle = "rgba(110,130,170,.5)";
    for (let y = 22; y < h; y += 15) c.fillRect(0, y, w, 1);
    c.fillStyle = "rgba(190,180,130,.8)";
    c.fillRect(w / 2 - 12, 0, 24, 7);
    lines.slice(0, 6).forEach((l, i) => {
      const y = 9 + i * 15;
      text(c, l.text, 6, y, "#24305c", 13);
      if (l.done) {
        c.fillStyle = "#24305c";
        c.fillRect(4, y + 6, Math.min(w - 8, [...l.text].length * 13), 1);
      }
    });
  };
}
/** 단서를 적어 붙인 쪽지 (글씨는 줄로만) */
const slip: Paint = (c, w, h) => {
  grime(c, w, h, [214, 204, 158], 8, 121);
  c.fillStyle = "rgba(40,44,90,.8)";
  const r = rng(122);
  for (let y = 9; y < h - 4; y += 6) c.fillRect(4, y, 10 + r() * (w - 18), 1);
  c.fillStyle = "rgba(200,190,150,1)";
  c.fillRect(w / 2 - 5, 0, 10, 4);
};
const poster: Paint = (c, w, h) => {
  grime(c, w, h, [28, 30, 44], 8, 131);
  const r = rng(132);
  for (let i = 0; i < 60; i++) {
    c.fillStyle = r() > 0.8 ? "#ffffff" : "#8890b8";
    c.fillRect((r() * w) | 0, (r() * h * 0.7) | 0, 1, 1);
  }
  c.fillStyle = "#b8bcc8";
  c.fillRect(0, h * 0.7, w, 1);
  text(c, "2000", 12, h * 0.36, "#d8dce8", 32);
  text(c, "D-DAY", 18, h * 0.74, "#a8b0c8", 16);
  c.fillStyle = "rgba(200,200,200,.4)";
  c.fillRect(0, h * 0.5, w, 1);
};
/** 온돌 조절기 */
export function boilerPaint(on: boolean): Paint {
  return (c, w, h) => {
    grime(c, w, h, [206, 202, 188], 6, 141);
    text(c, "난 방", 6, 3, "#404040", 13);
    c.fillStyle = "#28301c";
    c.fillRect(6, 19, 24, 13);
    text(c, on ? "24" : "11", 9, 20, on ? "#a0ff60" : "#507040", 13);
    c.fillStyle = on ? "#ff6030" : "#503028";
    c.fillRect(w - 13, 23, 5, 5);
  };
}
const ramen: Paint = (c, w, h) => {
  grime(c, w, h, [222, 214, 196], 5, 151);
  c.fillStyle = "#c02818";
  c.fillRect(0, 9, w, 17);
  text(c, "반지라면", 4, 11, "#ffe8a0", 13);
  text(c, "큰컵", 68, 11, "#ffe8a0", 13);
  c.fillStyle = "#282018";
  c.fillRect(0, h - 2, w, 1);
};
const broth: Paint = (c, w, h) => {
  grime(c, w, h, [170, 72, 26], 20, 161);
  c.strokeStyle = "#e8c878";
  for (let i = 0; i < 6; i++) c.strokeRect(2 + i * 4.5, 4 + ((i * 7) % 12), 11, 6);
};
const cassette: Paint = (c, w, h) => {
  c.fillStyle = "#26262a";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#e4dcc0";
  c.fillRect(4, 4, w - 8, h - 14);
  text(c, "쌤 곡", 15, 5, "#24305c", 13);
  c.fillStyle = "#26262a";
  c.fillRect(14, 21, w - 28, 8);
  c.fillStyle = "#e8e8e8";
  c.fillRect(18, 23, 5, 4);
  c.fillRect(w - 23, 23, 5, 4);
};
/** 카세트 겸용 라디오 앞면 */
const radio: Paint = (c, w, h) => {
  grime(c, w, h, [70, 72, 78], 8, 171);
  for (const x of [4, w - 34])
    for (let j = 0; j < 9; j++)
      for (let i = 0; i < 10; i++) {
        c.fillStyle = "#18181c";
        c.fillRect(x + i * 3, 12 + j * 3, 2, 2);
      }
  c.fillStyle = "#a8acb4";
  c.fillRect(38, 14, w - 76, 20);
  c.fillStyle = "#101014";
  c.fillRect(41, 18, w - 82, 11);
  c.fillStyle = "#c8ccd4";
  c.fillRect(6, 3, w - 12, 5);
  c.fillStyle = "#c03030";
  c.fillRect(w / 2, 3, 1, 5);
};
/** 창밖: 가로등 받은 옆집 담벼락 */
const alley: Paint = (c, w, h) => {
  grime(c, w, h, [132, 66, 40], 16, 181);
  c.fillStyle = "rgba(40,22,12,.7)";
  for (let y = 0; y < h; y += 8) {
    c.fillRect(0, y, w, 1);
    for (let x = (y / 8) % 2 ? 0 : 8; x < w; x += 16) c.fillRect(x, y, 1, 8);
  }
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "rgba(10,6,10,.75)");
  g.addColorStop(1, "rgba(255,170,80,.12)");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
};
const curtain: Paint = (c, w, h) => {
  for (let x = 0; x < w; x++) {
    const k = Math.sin(x * 0.55) * 16;
    c.fillStyle = css([52 + k * 0.7, 62 + k * 0.7, 104 + k]);
    c.fillRect(x, 0, 1, h);
  }
  stains(c, w, h, "rgba(16,16,36,.25)", 20, 191, 5);
};
/** 눈이 얇게 깔린 골목 바닥 */
const snow: Paint = (c, w, h) => {
  grime(c, w, h, [92, 88, 92], 16, 205);
  stains(c, w, h, "rgba(214,216,236,.8)", 90, 206, 9);
};
const concrete: Paint = (c, w, h) => {
  grime(c, w, h, [96, 92, 88], 18, 201);
  stains(c, w, h, "rgba(20,20,20,.3)", 24, 202, 6);
};
const chair: Paint = flat([46, 48, 58], 12, 211);
const metal: Paint = flat([120, 122, 126], 14, 221);
const cloth: Paint = flat([200, 200, 200], 22, 231);
const lampTube: Paint = flat([255, 255, 255], 0, 241);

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
  const t = (w: number, h: number, p: Paint): Tile => a.add(w, h, p);
  return {
    screen: t(256, 192, screenPaint("누리넷", [], true)),
    books: t(128, 96, books),
    calendar: t(128, 128, calendarPaint(1999, 27)),
    memo: t(128, 104, memoPaint([])),
    wardrobe: t(64, 128, wardrobe),
    door: t(64, 128, door),
    poster: t(80, 112, poster),
    floor: t(128, 64, jangpan),
    wall: t(64, 64, wallpaper),
    mold: t(64, 64, wallMold),
    ceiling: t(64, 64, ceilingTex),
    blanket: t(64, 64, blanket),
    desk: t(64, 64, wood([112, 82, 54], 301)),
    dark: t(32, 32, wood([54, 38, 26], 311)),
    beige: t(32, 32, beige),
    bezel: t(64, 64, bezel),
    vents: t(32, 32, vents),
    pc: t(96, 32, pcFront),
    keyboard: t(128, 32, keyboard),
    phone: t(48, 64, phone),
    slip: t(32, 32, slip),
    boiler: t(48, 36, boilerPaint(false)),
    ramen: t(104, 32, ramen),
    broth: t(32, 32, broth),
    cassette: t(64, 40, cassette),
    radio: t(96, 44, radio),
    alley: t(128, 64, alley),
    curtain: t(64, 64, curtain),
    snow: t(64, 64, snow),
    concrete: t(64, 64, concrete),
    chair: t(32, 32, chair),
    metal: t(16, 16, metal),
    cloth: t(32, 32, cloth),
    light: t(8, 8, lampTube),
  };
}
