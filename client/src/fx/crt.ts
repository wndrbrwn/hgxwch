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

/** 빗금이 유리 안쪽으로 들어오는 가장 먼 거리(px). 글은 끝까지 읽혀야 한다 */
export const CREEP_REACH_PX = 150;
/** 밤마다 번지는 정도 0~1 */
export const CREEP_NIGHT: Readonly<Record<string, number>> = { n1: 0.45, n2: 0.62, n3: 0.82, n4: 1, n5: 1 };
/** 연출이 끝나면 이만큼에 걸쳐 걷힌다 (초) */
export const CREEP_FADE_SEC = 9;

export const VERT = `attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}`;

// 화면 위에 덮는 투명 레이어. 아래 화면을 읽지 않고 어두움(알파)만 그린다.
// creep: 02:22 무렵 펜 빗금이 유리 가장자리에서 안쪽으로 번진다 (방의 그림자를 메우는 그 빗금, room3d/ink.ts).
export const FRAG = `precision highp float;
varying vec2 v;uniform float time,scan,vig,noise,flick,barrel,creep;uniform vec2 res;
float h(vec2 s){return fract(sin(dot(s,vec2(12.9898,78.233)))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}
float stroke(vec2 p,float a,float w){
  float c=cos(a),s=sin(a);vec2 q=vec2(c*p.x+s*p.y,-s*p.x+c*p.y)/8.;
  q.y+=(vn(q*vec2(.35,.5))-.5)*.9;float id=floor(q.y);
  float ww=w*(.5+.9*vn(vec2(q.x*.8,id*1.7)));
  return 1.-smoothstep(ww*.5-.09,ww*.5+.09,abs(fract(q.y)-.5));
}
void main(){
  vec2 c=v*2.-1.;c*=1.+dot(c,c)*barrel;
  if(abs(c.x)>1.||abs(c.y)>1.){gl_FragColor=vec4(0.,0.,0.,1.);return;}
  float line=.5+.5*cos(v.y*res.y*3.14159);
  float a=scan*line;
  vec2 d=v-.5;a+=vig*dot(d,d)*2.;
  a+=noise*h(floor(v*res/2.)+floor(time*24.));
  a+=flick*sin(time*6.28318*${CRT_FLICKER_HZ.toFixed(2)});
  a=clamp(a,0.,.6);
  if(creep>0.){
    vec2 px=v*res;
    // 가장자리까지의 거리(px). 모서리에서 먼저 시작하고, 번지는 앞줄은 들쭉날쭉하다
    float e=min(min(px.x,res.x-px.x),min(px.y,res.y-px.y))+.18*min(max(px.x,res.x-px.x)-res.x*.5,0.);
    float corner=1.-smoothstep(0.,.75,min(length((v-vec2(step(.5,v.x),step(.5,v.y)))*vec2(res.x/res.y,1.)),1.));
    // 말머리가 있는 왼쪽과 시계가 있는 위쪽은 덜 들어온다
    float spare=mix(.42,1.,smoothstep(0.,.3,v.x))*mix(1.,.4,smoothstep(.8,.97,v.y));
    float reach=spare*creep*(${CREEP_REACH_PX.toFixed(1)}*(.35+.65*corner)+34.*vn(px*.03));
    float k=1.-smoothstep(0.,reach+1.,e);
    if(k>0.){
      float s=max(stroke(px,.72,.5*k),stroke(px*1.05+9.,-.62,.44*max(0.,k*2.2-1.3)));
      a=max(a,s*min(1.,k*1.6)*.93);
    }
  }
  gl_FragColor=vec4(0.,0.,0.,a);
}`;

/** fx_ramp 목표별 CRT 강도 증가분. 모르는 이름은 0. 상한을 둬서 갑자기 어두워지지 않게 한다. */
export const FX_BOOST: Readonly<Record<string, number>> = { vhs_light: 0.25 };
export const FX_MIN_SEC = 3;

/** level을 target 쪽으로 옮긴다. 0에서 1까지 sec초 걸리는 빠르기로만 (갑자기 켜지거나 꺼지지 않는다) */
export function ramp(level: number, target: number, sec: number, dt: number): number {
  const step = Math.max(0, dt) / Math.max(FX_MIN_SEC, Number.isFinite(sec) ? sec : FX_MIN_SEC);
  return level + Math.max(-step, Math.min(step, target - level));
}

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

/** 창 크기에 맞는 확대 배율. 0.5 단위로 내림한다. 1배도 안 들어가는 창(휴대폰, 작은 창)에서만 잘리지 않게 화면에 꼭 맞춰 줄인다 (테두리는 잘려도 된다). */
export function fitScale(viewW: number, viewH: number): number {
  const w = SCREEN_W + BEZEL * 2;
  const h = SCREEN_H + BEZEL * 2;
  if (!(viewW > 0 && viewH > 0)) return 1;
  const raw = Math.min(viewW / w, viewH / h);
  if (raw >= 1) return Math.floor(raw * 2) / 2;
  return Math.min(1, viewW / SCREEN_W, viewH / SCREEN_H);
}

/** 이만큼(px) 넘게 가려지면 휴대폰 화면 자판이 올라온 것으로 본다. 주소창이 접히는 정도로는 움직이지 않는다 */
export const KEYBOARD_MIN = 120;

/**
 * 화면 자판이 올라왔을 때 모니터를 둘 자리(창 위에서 px). 자판 위에 다 들어가면 그 가운데, 아니면 입력줄이 보이게 아래쪽을 맞춘다.
 * 자판이 없거나 손가락으로 키워 보는 중이면 null (늘 하던 대로 창 가운데). 크기는 줄이지 않는다
 */
export function keyboardFrame(view: { top: number; height: number; zoom: number }, winH: number, scale: number): { top: number; height: number } | null {
  if (Math.abs(view.zoom - 1) > 0.05 || winH - view.height < KEYBOARD_MIN) return null;
  const h = SCREEN_H * scale;
  return h <= view.height ? { top: view.top, height: view.height } : { top: view.top + view.height - h, height: h };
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
