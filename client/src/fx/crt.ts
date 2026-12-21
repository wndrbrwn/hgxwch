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
varying vec2 v;uniform float time,scan,vig,noise,flick;uniform vec2 res;
float h(vec2 s){return fract(sin(dot(s,vec2(12.9898,78.233)))*43758.5453);}
void main(){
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
