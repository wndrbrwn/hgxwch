// 메뉴 화면 위의 도트 그림 (16색). 메인 메뉴는 연말 밤 도시와 남은 시간, 동호회는 별자리.
// 창문과 별의 수는 밤마다 달라진다. 화면 어디에서도 이유를 말하지 않는다.
import { CLUB } from "../text/front";
import { useEffect, useRef } from "react";
import { rng } from "../room3d/engine";
import { minutesToY2K } from "../game/y2k";

export const ART_W = 312;
export const ART_H = 62;

const PAL = { bg: "#0000a8", far: "#00006a", near: "#000038", white: "#ffffff", grey: "#a8a8a8", yellow: "#ffff55", cyan: "#55ffff", blue: "#5555ff", red: "#ff5555" } as const;

/** 밤마다 한꺼번에 켜져 있는 흰 창문 수 */
export const WHITE_WINDOWS: Readonly<Record<string, number>> = { n1: 0, n2: 7, n3: 49, n4: 343, n5: 343 };
/** 별자리에서 아직 보이는 별 수 */
export const STARS_LEFT: Readonly<Record<string, number>> = { n1: 7, n2: 6, n3: 5, n4: 3, n5: 1 };

/** 남은 시간을 전광판 숫자로: 시간:분. 지났으면 00:00 */
export function boardDigits(clock: string | null | undefined): string {
  const min = minutesToY2K(clock) ?? 0;
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

const SEG: Record<string, string> = { "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc", "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg" };

function digit(c: CanvasRenderingContext2D, ch: string, x: number, y: number) {
  if (ch === ":") {
    c.fillRect(x + 1, y + 6, 2, 2);
    c.fillRect(x + 1, y + 13, 2, 2);
    return 6;
  }
  const on = SEG[ch] ?? "";
  if (on.includes("a")) c.fillRect(x + 1, y, 8, 2);
  if (on.includes("g")) c.fillRect(x + 1, y + 9, 8, 2);
  if (on.includes("d")) c.fillRect(x + 1, y + 18, 8, 2);
  if (on.includes("f")) c.fillRect(x, y + 1, 2, 8);
  if (on.includes("b")) c.fillRect(x + 8, y + 1, 2, 8);
  if (on.includes("e")) c.fillRect(x, y + 11, 2, 8);
  if (on.includes("c")) c.fillRect(x + 8, y + 11, 2, 8);
  return 13;
}

export function paintCity(c: CanvasRenderingContext2D, night: string, clock: string | null | undefined) {
  const r = rng(1999);
  c.fillStyle = PAL.bg;
  c.fillRect(0, 0, ART_W, ART_H);
  for (let i = 0; i < 70; i++) {
    c.fillStyle = r() < 0.3 ? PAL.white : PAL.blue;
    c.fillRect(Math.floor(r() * ART_W), Math.floor(r() * 44), 1, 1);
  }
  c.fillStyle = PAL.far;
  for (let x = 0; x < ART_W; ) {
    const w = 10 + Math.floor(r() * 22);
    const h = 12 + Math.floor(r() * 18);
    c.fillRect(x, ART_H - h, w - 2, h);
    x += w;
  }
  const spots: [number, number][] = [];
  for (let x = -4; x < ART_W; ) {
    // 복도식 아파트와 낮은 건물
    const w = 26 + Math.floor(r() * 26);
    const h = 10 + Math.floor(r() * 32);
    c.fillStyle = PAL.near;
    c.fillRect(x, ART_H - h, w - 3, h);
    if (r() < 0.5) c.fillRect(x + 5, ART_H - h - 4, 4, 4);
    for (let wy = ART_H - h + 3; wy < ART_H - 3; wy += 4) for (let wx = x + 3; wx < x + w - 6; wx += 4) spots.push([wx, wy]);
    x += w;
  }
  // 새벽이 깊을수록 창이 꺼진다
  const m = /T(\d\d):(\d\d)/.exec(clock ?? "");
  const hour = m ? (Number(m[1]) + 24 - 22) % 24 : 1;
  const awake = Math.max(0.04, 0.3 - hour * 0.045);
  for (const [x, y] of spots) {
    const k = r();
    if (k > awake) continue;
    c.fillStyle = k < awake * 0.2 ? PAL.cyan : PAL.yellow;
    c.fillRect(x, y, 2, 2);
  }
  const pick = rng(222);
  const pool = [...spots];
  c.fillStyle = PAL.white;
  for (let n = WHITE_WINDOWS[night] ?? 0; n > 0 && pool.length; n--) {
    const [s] = pool.splice(Math.floor(pick() * pool.length), 1);
    c.fillRect(s![0], s![1], 2, 2);
  }
  // 옥상 전광판
  const t = boardDigits(clock);
  const w = [...t].reduce((a, ch) => a + (ch === ":" ? 6 : 13), 0) + 9;
  const bx = ART_W - w - 14;
  c.fillStyle = "#000000";
  c.fillRect(bx, 5, w, 30);
  c.fillRect(bx + 8, 35, 2, 27);
  c.fillRect(bx + w - 10, 35, 2, 27);
  c.fillStyle = PAL.grey;
  c.fillRect(bx, 5, w, 1);
  c.fillRect(bx, 34, w, 1);
  c.fillRect(bx, 5, 1, 30);
  c.fillRect(bx + w - 1, 5, 1, 30);
  c.fillStyle = PAL.red;
  let x = bx + 6;
  for (const ch of t) x += digit(c, ch, x, 10);
}

/** 별자리 별 일곱 개. 끈으로 묶인 두 마리처럼 꺾인다 */
const STARS: readonly [number, number][] = [[172, 44], [186, 30], [206, 40], [226, 50], [248, 34], [262, 18], [284, 12]];

export function paintStars(c: CanvasRenderingContext2D, night: string) {
  const r = rng(971221);
  c.fillStyle = PAL.near;
  c.fillRect(0, 0, ART_W, ART_H);
  for (let i = 0; i < 150; i++) {
    c.fillStyle = r() < 0.15 ? PAL.cyan : r() < 0.4 ? PAL.grey : PAL.blue;
    c.fillRect(Math.floor(r() * ART_W), Math.floor(r() * ART_H), 1, 1);
  }
  const left = STARS_LEFT[night] ?? 7;
  c.fillStyle = PAL.blue;
  for (let i = 0; i + 1 < STARS.length; i++) {
    const [x0, y0] = STARS[i]!;
    const [x1, y1] = STARS[i + 1]!;
    for (let k = 0; k < 9; k += 2) c.fillRect(Math.round(x0 + ((x1 - x0) * k) / 8), Math.round(y0 + ((y1 - y0) * k) / 8), 1, 1);
  }
  STARS.forEach(([x, y], i) => {
    if (i >= left) return;
    c.fillStyle = PAL.white;
    c.fillRect(x - 3, y, 7, 1);
    c.fillRect(x, y - 3, 1, 7);
    c.fillRect(x - 1, y - 1, 3, 3);
  });
  c.font = '32px "NeoDunggeunmo", "HgxSymbols", "GulimChe", monospace';
  c.textBaseline = "top";
  c.fillStyle = PAL.blue;
  c.fillText(CLUB.title, 14, 16);
  c.fillStyle = PAL.white;
  c.fillText(CLUB.title, 12, 14);
}

export function MenuArt(props: { paint(c: CanvasRenderingContext2D): void; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { paint } = props;
  useEffect(() => {
    let live = true;
    const draw = () => {
      const c = live ? ref.current?.getContext?.("2d") : null;
      if (c) paint(c);
    };
    draw();
    void document.fonts?.load?.('32px "NeoDunggeunmo"', "별").then(draw, () => undefined);
    return () => {
      live = false;
    };
  }, [paint]);
  return <canvas ref={ref} className="menu-art" width={ART_W} height={ART_H} role="img" aria-label={props.label} />;
}
