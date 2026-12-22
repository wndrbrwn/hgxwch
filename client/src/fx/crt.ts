// CRT 화면 효과 설정. 순수 함수라서 상한을 테스트로 고정한다.
// 놀래키기 금지: 밝기 변화는 작고 느리게, 갑작스러운 변화는 만들지 않는다 (CLAUDE.md 원칙 5).

export interface CrtParams {
  scanline: number; // 주사선 어둡기 0~
  vignette: number; // 가장자리 어둡기
  noise: number; // 잔잡음 세기
  flicker: number; // 밝기 떨림 폭
}

export const CRT_LIMITS: Readonly<CrtParams> = { scanline: 0.28, vignette: 0.45, noise: 0.05, flicker: 0.02 };
export const CRT_FLICKER_HZ = 0.7; // 깜빡임 속도 상한 (초당 1회 미만)

/** 설정의 효과 강도(0~1)를 셰이더 값으로. 범위를 벗어나거나 NaN이면 끈다/자른다. */
export function crtParams(intensity: number): CrtParams {
  const k = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 0;
  return {
    scanline: CRT_LIMITS.scanline * k,
    vignette: CRT_LIMITS.vignette * k,
    noise: CRT_LIMITS.noise * k,
    flicker: CRT_LIMITS.flicker * k,
  };
}

export const VERT = `attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}`;

// 화면 위에 덮는 투명 레이어. 아래 화면을 읽지 않고 어두움(알파)만 그린다.
export const FRAG = `precision mediump float;
varying vec2 v;uniform float time,scan,vig,noise,flick,barrel;uniform vec2 res;
float h(vec2 s){return fract(sin(dot(s,vec2(12.9898,78.233)))*43758.5453);}
void main(){
  vec2 c=v*2.-1.;c*=1.+dot(c,c)*barrel;
  if(abs(c.x)>1.||abs(c.y)>1.){gl_FragColor=vec4(0.,0.,0.,1.);return;}
  float line=.5+.5*cos(v.y*res.y*3.14159);
  float a=scan*line;
  vec2 d=v-.5;a+=vig*dot(d,d)*2.;
  a+=noise*h(floor(v*res/2.)+floor(time*24.));
  a+=flick*sin(time*6.28318*${CRT_FLICKER_HZ.toFixed(2)});
  gl_FragColor=vec4(0.,0.,0.,clamp(a,0.,.6));
}`;

/** fx_ramp 목표별 CRT 강도 증가분. 모르는 이름은 0. 상한을 둬서 갑자기 어두워지지 않게 한다. */
export const FX_BOOST: Readonly<Record<string, number>> = { vhs_light: 0.25 };
export const FX_MIN_SEC = 3;

/** 시작 후 elapsed초 시점의 증가분. 선형으로 천천히 올리고 목표를 넘지 않는다. */
export function fxBoost(to: string, sec: number, elapsed: number): number {
  const goal = FX_BOOST[to] ?? 0;
  const dur = Math.max(FX_MIN_SEC, Number.isFinite(sec) ? sec : FX_MIN_SEC);
  const t = Number.isFinite(elapsed) ? Math.min(1, Math.max(0, elapsed / dur)) : 0;
  return goal * t;
}

// ---------------------------------------------------------------- 모니터 (화면 틀, 곡면, 색 번짐)

/** 통신 화면의 논리 크기 (style-guide 2.1). */
export const SCREEN_W = 640;
export const SCREEN_H = 480;
/** 화면 둘레의 각진 모니터 테두리 두께. 확대 계산에 포함한다. */
export const BEZEL = 16;

/** 창 크기에 맞는 확대 배율. 0.5 단위로 내림하고 1배 밑으로는 줄이지 않는다 (줄이면 글자가 뭉개진다). */
export function fitScale(viewW: number, viewH: number): number {
  const w = SCREEN_W + BEZEL * 2;
  const h = SCREEN_H + BEZEL * 2;
  if (!(viewW > 0 && viewH > 0)) return 1;
  const raw = Math.min(viewW / w, viewH / h);
  return Math.max(1, Math.floor(raw * 2) / 2);
}

/**
 * 효과 강도(0~1)별 모니터 값. 강도 0이면 평평한 화면.
 * 상한: 곡면은 시험판(prototypes/vhs-demo) 통신 화면 값 0.035, 색 번짐·번짐은 1px 밑. 1px이면 획이 분홍으로 갈라져 글자가 안 읽힌다.
 */
export const MONITOR_LIMITS = { barrel: 0.035, fringePx: 0.35, blurPx: 0.35 } as const;

/**
 * 글자까지 휘는 곡면을 켜는 가장 작은 확대 배율. 변위 필터는 가장 가까운 점을 읽어서, 3배보다 작으면
 * 비트맵 글꼴의 획과 박스 선이 줄마다 어긋난다(1366x768에서 확인). 그 밑에서는 유리 테두리만 휘게 가린다.
 */
export const CURVE_MIN_SCALE = 3;
/** 유리 테두리 모양. 글자는 건드리지 않고 모서리만 둥글게 어둡다 */
export const GLASS_BARREL = 0.015;

export function monitorParams(intensity: number, scale = CURVE_MIN_SCALE): { barrel: number; fringePx: number; blurPx: number } {
  const k = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 0;
  // 곡면은 강도와 무관하게 켜고 끄기만 한다 (화면 모양이 연출 중에 출렁이면 안 된다). 창 크기가 바뀔 때만 바뀐다
  return {
    barrel: k > 0 && scale >= CURVE_MIN_SCALE ? MONITOR_LIMITS.barrel : 0,
    fringePx: MONITOR_LIMITS.fringePx * Math.min(1, k * 1.5),
    blurPx: MONITOR_LIMITS.blurPx * k,
  };
}

/**
 * 볼록 곡면: 화면 위치(px)에서 원본을 읽어 올 위치까지의 거리(px).
 * 시험판 셰이더 `c*=1.+dot(c,c)*k`와 같은 식이다. 가운데는 0, 모서리로 갈수록 바깥을 읽는다.
 */
export function barrelOffset(x: number, y: number, k: number, w = SCREEN_W, h = SCREEN_H): [number, number] {
  const cx = (x / w) * 2 - 1;
  const cy = (y / h) * 2 - 1;
  const r2 = cx * cx + cy * cy;
  return [cx * k * r2 * (w / 2), cy * k * r2 * (h / 2)];
}

/** feDisplacementMap의 scale. 최대 이동 거리의 두 배보다 커야 8비트 값 안에 들어간다. */
export function displacementScale(k: number, w = SCREEN_W, h = SCREEN_H): number {
  const [dx, dy] = barrelOffset(w, h, k, w, h);
  return Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 2) + 2;
}

/** 곡면용 변위 지도(RGBA). R=가로, G=세로, 0.5가 이동 없음. */
export function barrelMap(k: number, w = SCREEN_W, h = SCREEN_H): Uint8ClampedArray {
  const s = displacementScale(k, w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [dx, dy] = barrelOffset(x + 0.5, y + 0.5, k, w, h);
      const i = (y * w + x) * 4;
      out[i] = Math.round((0.5 + dx / s) * 255);
      out[i + 1] = Math.round((0.5 + dy / s) * 255);
      out[i + 2] = 128;
      out[i + 3] = 255;
    }
  }
  return out;
}
