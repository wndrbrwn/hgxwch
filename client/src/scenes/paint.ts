// 장면 텍스처를 칠하는 붓. 모두 작은 도트 그림이고, 같은 씨앗이면 늘 같은 그림이 나온다.
import { rng, type Paint } from "../room3d/engine";
import { SIGN_FONT } from "./SceneCanvas";

const hex = (c: string): [number, number, number] => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

/** 바탕색 위에 얼룩과 잔점 */
export const grain = (color: string, amount: number, seed: number): Paint => (c, w, h) => {
  const r = rng(seed);
  const [R, G, B] = hex(color);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = 1 + (r() - 0.5) * amount;
      c.fillStyle = `rgb(${R * k},${G * k},${B * k})`;
      c.fillRect(x, y, 1, 1);
    }
};

/** 위에서 흘러내린 때 */
export const stains = (seed: number, n: number, color = "rgba(0,0,0,.16)"): Paint => (c, w, h) => {
  const r = rng(seed);
  c.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const x = Math.floor(r() * w);
    const y = Math.floor(r() * h * 0.6);
    const l = Math.floor(r() * h * 0.5);
    for (let k = 0; k < l; k++) if (r() < 1 - k / l) c.fillRect(x + (r() < 0.15 ? 1 : 0), y + k, 1 + Math.floor(r() * 2), 1);
  }
};

export const layers = (...ps: Paint[]): Paint => (c, w, h) => ps.forEach((p) => p(c, w, h));

/** 빨간 벽돌. 벽돌마다 색이 조금씩 다르다 */
export const brick = (seed: number): Paint => (c, w, h) => {
  grain("#4a4038", 0.3, seed)(c, w, h);
  const r = rng(seed + 1);
  for (let row = 0; row * 8 < h; row++)
    for (let i = -1; i * 16 < w; i++) {
      const x = i * 16 + (row % 2) * 8;
      const k = 0.75 + r() * 0.4;
      c.fillStyle = `rgb(${132 * k},${64 * k},${48 * k})`;
      c.fillRect(x + 1, row * 8 + 1, 15, 7);
      c.fillStyle = "rgba(0,0,0,.2)";
      c.fillRect(x + 1, row * 8 + 7, 15, 1);
      if (r() < 0.3) c.fillRect(x + 2 + Math.floor(r() * 10), row * 8 + 3, 2, 1);
    }
};

/** 납작한 비트맵 글자 한 줄. 16px의 정수배만 쓴다 */
export function text(c: CanvasRenderingContext2D, s: string, x: number, y: number, color: string, px = 16, align: CanvasTextAlign = "left") {
  c.font = `${px}px ${SIGN_FONT}`;
  c.textBaseline = "top";
  c.textAlign = align;
  c.fillStyle = color;
  c.fillText(s, x, y);
}

/** 간판. 가장자리가 어둡고 전등 하나가 약하다 */
export const sign = (s: string, bg: string, fg: string, px = 32, sub?: string): Paint => (c, w, h) => {
  grain(bg, 0.08, s.length * 31)(c, w, h);
  c.fillStyle = "rgba(0,0,0,.3)";
  c.fillRect(0, 0, w, 2);
  c.fillRect(0, h - 2, w, 2);
  c.fillRect(Math.floor(w * 0.72), 0, 10, h);
  text(c, s, w / 2, Math.floor((h - px) / 2) - (sub ? 8 : 0), fg, px, "center");
  if (sub) text(c, sub, w / 2, h - 20, fg, 16, "center");
};
