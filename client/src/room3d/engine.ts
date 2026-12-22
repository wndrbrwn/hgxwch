// 저해상도 로우폴리 장면 엔진. 방(room.ts)과 PC방이 같이 쓴다. 장면 내용은 여기 넣지 않는다.
// 1990년대 말 게임기처럼: 세로 240줄, 꼭짓점이 화면 격자에 붙어 떨리고, 텍스처는 원근 보정 없이 휘고, 색은 15비트 + 디더.
// 좌표는 미터. x 오른쪽, y 위, z 뒤(카메라 쪽). yaw 0은 -z를 본다. 새 의존성 없이 WebGL1만 쓴다.

export type V3 = readonly [number, number, number];
/** 아틀라스 안의 칸 (0~1 좌표) */
export interface Tile {
  u: number;
  v: number;
  w: number;
  h: number;
}
export interface Camera {
  pos: V3;
  yaw: number;
  /** 위를 보면 + */
  pitch: number;
  /** 세로 시야각 (라디안) */
  fov: number;
}
export interface Light {
  pos: V3;
  /** 밝기까지 곱한 색 */
  color: V3;
  /** 밝기가 1/4로 줄어드는 거리 */
  radius: number;
}

// ---------------------------------------------------------------- 행렬 (열 우선, 순수 함수)

export type Mat4 = Float32Array;
export const identity = (): Mat4 => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!;
      o[c * 4 + r] = s;
    }
  return o;
}

export function translation(x: number, y: number, z: number): Mat4 {
  const m = identity();
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}
export function rotationY(a: number): Mat4 {
  const m = identity();
  m[0] = Math.cos(a);
  m[2] = -Math.sin(a);
  m[8] = Math.sin(a);
  m[10] = Math.cos(a);
  return m;
}
export function rotationX(a: number): Mat4 {
  const m = identity();
  m[5] = Math.cos(a);
  m[6] = Math.sin(a);
  m[9] = -Math.sin(a);
  m[10] = Math.cos(a);
  return m;
}
export function rotationZ(a: number): Mat4 {
  const m = identity();
  m[0] = Math.cos(a);
  m[1] = Math.sin(a);
  m[4] = -Math.sin(a);
  m[5] = Math.cos(a);
  return m;
}
/** (x,y,z)에 놓고 yaw만큼 돌린다 */
export const place = (x: number, y: number, z: number, yaw = 0): Mat4 => multiply(translation(x, y, z), rotationY(yaw));

export function apply(m: Mat4, [x, y, z]: V3): [number, number, number] {
  return [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
  ];
}

export function perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

export const NEAR = 0.04;
export const FAR = 40;

export function viewProjection(cam: Camera, aspect: number): Mat4 {
  const view = multiply(multiply(rotationX(-cam.pitch), rotationY(-cam.yaw)), translation(-cam.pos[0], -cam.pos[1], -cam.pos[2]));
  return multiply(perspective(cam.fov, aspect, NEAR, FAR), view);
}

/** 카메라가 보는 방향 (단위 벡터) */
export function forward(yaw: number, pitch: number): [number, number, number] {
  return [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
}

// ---------------------------------------------------------------- 상자·면 쌓기

/** 꼭짓점 하나: 위치3 법선3 uv2 칸4 색3 스스로빛남1 */
export const STRIDE = 16;

export interface FaceOpts {
  /** 곱하는 색 (기본 흰색) */
  tint?: V3;
  /** 0이면 빛을 받고, 1이면 제 색 그대로 (모니터, 창밖 가로등) */
  glow?: number;
  /** 텍스처 한 장이 덮는 크기(m). 없으면 면 전체에 한 장 */
  size?: number;
  /** 나누는 칸 크기(m). 작을수록 빛이 곱고 텍스처가 덜 휜다 */
  cell?: number;
}
export type BoxTiles = Tile | { top?: Tile | null; bottom?: Tile | null; front?: Tile | null; back?: Tile | null; left?: Tile | null; right?: Tile | null; all?: Tile };

const sub = (a: V3, b: V3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const isTile = (t: BoxTiles): t is Tile => "u" in t;

export class MeshBuilder {
  readonly data: number[] = [];
  private stack: Mat4[] = [identity()];

  /** fn 안에서 쌓는 것은 모두 m만큼 옮겨진다 */
  at(m: Mat4, fn: () => void): this {
    this.stack.push(multiply(this.stack[this.stack.length - 1]!, m));
    fn();
    this.stack.pop();
    return this;
  }

  /** 네 점짜리 면. 보이는 쪽에서 왼쪽 위 → 오른쪽 위 → 오른쪽 아래 → 왼쪽 아래 */
  quad(tl: V3, tr: V3, br: V3, bl: V3, tile: Tile, o: FaceOpts = {}): this {
    const m = this.stack[this.stack.length - 1]!;
    const w = len(sub(tr, tl));
    const h = len(sub(bl, tl));
    const cell = o.cell ?? 0.45;
    const nx = Math.max(1, Math.ceil(w / cell));
    const ny = Math.max(1, Math.ceil(h / cell));
    const e1 = sub(bl, tl);
    // 세모(위 두 점이 같음)면 아랫변으로 법선을 구한다. 0이면 빛을 못 받아 까맣게 나온다
    const e2 = w > 1e-6 ? sub(tr, tl) : sub(br, bl);
    const n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const nl = len(n) || 1;
    const o0 = apply(m, [0, 0, 0]);
    const nw = sub(apply(m, [n[0] / nl, n[1] / nl, n[2] / nl]), o0);
    // 면 전체에 한 장일 때는 끝 줄이 반대쪽 픽셀로 넘어가지 않게 아주 조금 안쪽만 쓴다
    const su = o.size ? w / o.size : 0.9995;
    const sv = o.size ? h / o.size : 0.9995;
    const tint = o.tint ?? [1, 1, 1];
    const lerp = (s: number, t: number): V3 => {
      const k = (i: 0 | 1 | 2) => (tl[i] * (1 - s) + tr[i] * s) * (1 - t) + (bl[i] * (1 - s) + br[i] * s) * t;
      return apply(m, [k(0), k(1), k(2)]);
    };
    const push = (i: number, j: number) => {
      const s = i / nx;
      const t = j / ny;
      this.data.push(...lerp(s, t), ...nw, s * su, t * sv, tile.u, tile.v, tile.w, tile.h, ...tint, o.glow ?? 0);
    };
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        push(i, j);
        push(i, j + 1);
        push(i + 1, j);
        push(i + 1, j);
        push(i, j + 1);
        push(i + 1, j + 1);
      }
    return this;
  }

  /** 축에 나란한 상자. 면마다 다른 칸을 쓰거나 null로 뺀다 */
  box(a: V3, b: V3, tiles: BoxTiles, o: FaceOpts = {}): this {
    const [x0, y0, z0] = a;
    const [x1, y1, z1] = b;
    const t = (k: "top" | "bottom" | "front" | "back" | "left" | "right") => (isTile(tiles) ? tiles : tiles[k] === undefined ? tiles.all : tiles[k]);
    const f = (tile: Tile | null | undefined, tl: V3, tr: V3, br: V3, bl: V3) => tile && this.quad(tl, tr, br, bl, tile, o);
    f(t("front"), [x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]);
    f(t("back"), [x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]);
    f(t("left"), [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]);
    f(t("right"), [x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]);
    f(t("top"), [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]);
    f(t("bottom"), [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]);
    return this;
  }

  /** 여러 모로 깎은 기둥 (컵, 전등, 손잡이). r0은 아래, r1은 위 반지름 */
  cylinder(cx: number, y0: number, cz: number, r0: number, r1: number, h: number, side: Tile, cap: Tile | null, o: FaceOpts = {}, n = 8): this {
    const p = (i: number, r: number, y: number): V3 => [cx + Math.cos((i / n) * Math.PI * 2) * r, y, cz + Math.sin((i / n) * Math.PI * 2) * r];
    for (let i = 0; i < n; i++) {
      const s: Tile = { u: side.u + (side.w * i) / n, v: side.v, w: side.w / n, h: side.h };
      this.quad(p(i + 1, r1, y0 + h), p(i, r1, y0 + h), p(i, r0, y0), p(i + 1, r0, y0), s, o);
      if (cap) this.quad([cx, y0 + h, cz], [cx, y0 + h, cz], p(i + 1, r1, y0 + h), p(i, r1, y0 + h), cap, { ...o, cell: 9 });
    }
    return this;
  }
}

// ---------------------------------------------------------------- 텍스처 아틀라스

export const ATLAS = 1024;

/** 줄을 맞춰 칸을 나눠 준다. 자리가 없으면 오류 */
export class Packer {
  private x = 0;
  private y = 0;
  private row = 0;
  constructor(readonly size = ATLAS) {}
  /** 픽셀 위치 */
  add(w: number, h: number): { x: number; y: number } {
    if (this.x + w > this.size) {
      this.x = 0;
      this.y += this.row;
      this.row = 0;
    }
    if (w > this.size || this.y + h > this.size) throw new Error("텍스처 자리가 없다");
    const at = { x: this.x, y: this.y };
    this.x += w;
    this.row = Math.max(this.row, h);
    return at;
  }
}

export type Paint = (c: CanvasRenderingContext2D, w: number, h: number) => void;

export class Atlas {
  readonly canvas: HTMLCanvasElement;
  private readonly packer = new Packer();
  private readonly spots = new Map<Tile, { x: number; y: number; w: number; h: number }>();
  /** 다시 칠한 칸 (엔진이 가져가 GPU에 올린다) */
  dirty: { x: number; y: number; w: number; h: number }[] = [];
  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.canvas.height = ATLAS;
  }
  add(w: number, h: number, paint: Paint): Tile {
    const { x, y } = this.packer.add(w, h);
    const tile: Tile = { u: x / ATLAS, v: y / ATLAS, w: w / ATLAS, h: h / ATLAS };
    this.spots.set(tile, { x, y, w, h });
    this.repaint(tile, paint);
    return tile;
  }
  repaint(tile: Tile, paint: Paint): void {
    const s = this.spots.get(tile);
    const c = this.canvas.getContext("2d", { willReadFrequently: true });
    if (!s || !c) return;
    c.save();
    c.beginPath();
    c.rect(s.x, s.y, s.w, s.h);
    c.clip();
    c.clearRect(s.x, s.y, s.w, s.h);
    c.translate(s.x, s.y);
    c.imageSmoothingEnabled = false;
    paint(c, s.w, s.h);
    c.restore();
    this.dirty.push(s);
  }
}

/** 같은 씨앗이면 늘 같은 난수 (텍스처가 켤 때마다 바뀌지 않게) */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- 셰이더

export const MAX_LIGHTS = 5;

export const VERT = `attribute vec3 aPos;attribute vec3 aNrm;attribute vec2 aUv;attribute vec4 aTile;attribute vec4 aCol;
uniform mat4 uVP;uniform mat4 uModel;uniform vec2 uRes;uniform vec3 uAmb;uniform vec3 uGlow;
uniform vec3 uLp[${MAX_LIGHTS}];uniform vec3 uLc[${MAX_LIGHTS}];uniform float uLr[${MAX_LIGHTS}];
varying vec3 vUv;varying vec4 vTile;varying vec3 vCol;varying float vFog;
void main(){
  vec4 w=uModel*vec4(aPos,1.);vec3 n=normalize((uModel*vec4(aNrm,0.)).xyz);
  vec4 p=uVP*w;
  if(p.w>.05){vec2 g=uRes*.5;p.xy=floor(p.xy/p.w*g+.5)/g*p.w;}
  vec3 l=uAmb;
  for(int i=0;i<${MAX_LIGHTS};i++){vec3 d=uLp[i]-w.xyz;float r=length(d);float k=r/uLr[i];
    l+=uLc[i]*(.25+.75*max(0.,dot(n,d/max(r,.01))))/(1.+3.*k*k);}
  vCol=aCol.rgb*mix(l,uGlow,aCol.a);
  vUv=vec3(aUv*p.w,p.w);vTile=aTile;vFog=p.w;gl_Position=p;
}`;

export const FRAG = `precision mediump float;
varying vec3 vUv;varying vec4 vTile;varying vec3 vCol;varying float vFog;
uniform sampler2D uTex;uniform vec3 uFogC;uniform vec2 uFogR;uniform float uTime;
float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}
void main(){
  vec2 uv=fract(vUv.xy/vUv.z);
  vec4 t=texture2D(uTex,vTile.xy+uv*vTile.zw);
  if(t.a<.5)discard;
  vec3 c=t.rgb*vCol;
  c=mix(c,uFogC,clamp((vFog-uFogR.x)/(uFogR.y-uFogR.x),0.,1.));
  vec2 q=gl_FragCoord.xy;
  float d=b2(q*.5)*.25+b2(q);
  float g=fract(sin(dot(q+floor(uTime*12.)*7.,vec2(12.9898,78.233)))*43758.5453)-.5;
  c+=g*.022;
  c*=mod(q.y,2.)<1.?1.:.9;
  gl_FragColor=vec4(floor(c*31.+d)/31.,1.);
}`;

export interface Scene {
  camera: Camera;
  /** 최대 MAX_LIGHTS개. 남으면 잘린다 */
  lights: readonly Light[];
  ambient: V3;
  fog: { color: V3; near: number; far: number };
  /** 스스로 빛나는 면에 곱하는 색 (정전이면 어둡게). 기본 흰색 */
  glow?: V3;
  time: number;
}
export interface Mesh {
  readonly buffer: WebGLBuffer;
  readonly count: number;
}
export interface Engine {
  mesh(b: MeshBuilder): Mesh;
  free(m: Mesh): void;
  /** 안쪽 해상도를 정한다 (세로 240줄 기준) */
  resize(cssW: number, cssH: number): void;
  draw(scene: Scene, items: readonly { mesh: Mesh; model?: Mat4 }[]): void;
  dispose(): void;
}

export const LINES = 240;
/** 화면 비율에 맞춘 안쪽 해상도. 세로는 늘 240줄 */
export function innerSize(cssW: number, cssH: number): [number, number] {
  if (!(cssW > 0 && cssH > 0)) return [320, LINES];
  return [Math.max(160, Math.min(640, Math.round((cssW / cssH) * LINES))), LINES];
}

/** WebGL을 못 쓰면 null. 그러면 부르는 쪽은 장면 없이 간다 */
export function createEngine(canvas: HTMLCanvasElement, atlas: Atlas): Engine | null {
  const gl = canvas.getContext?.("webgl", { alpha: false, antialias: false, preserveDrawingBuffer: false });
  if (!gl) return null;
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const u = (n: string) => gl.getUniformLocation(prog, n);
  const U = {
    vp: u("uVP"), model: u("uModel"), res: u("uRes"), amb: u("uAmb"), glow: u("uGlow"), lp: u("uLp"), lc: u("uLc"), lr: u("uLr"),
    fogC: u("uFogC"), fogR: u("uFogR"), time: u("uTime"),
  };
  const attrs: [number, number, number][] = [
    [gl.getAttribLocation(prog, "aPos"), 3, 0],
    [gl.getAttribLocation(prog, "aNrm"), 3, 3],
    [gl.getAttribLocation(prog, "aUv"), 2, 6],
    [gl.getAttribLocation(prog, "aTile"), 4, 8],
    [gl.getAttribLocation(prog, "aCol"), 4, 12],
  ];
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
  atlas.dirty = [];
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  const upload = () => {
    if (!atlas.dirty.length) return;
    const c = atlas.canvas.getContext("2d")!;
    for (const s of atlas.dirty) gl.texSubImage2D(gl.TEXTURE_2D, 0, s.x, s.y, gl.RGBA, gl.UNSIGNED_BYTE, c.getImageData(s.x, s.y, s.w, s.h));
    atlas.dirty = [];
  };
  const I = identity();
  return {
    mesh(b) {
      const buffer = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(b.data), gl.STATIC_DRAW);
      return { buffer, count: b.data.length / STRIDE };
    },
    free: (m) => gl.deleteBuffer(m.buffer),
    resize(w, h) {
      const [iw, ih] = innerSize(w, h);
      if (canvas.width !== iw || canvas.height !== ih) {
        canvas.width = iw;
        canvas.height = ih;
      }
      gl.viewport(0, 0, iw, ih);
    },
    draw(s, items) {
      upload();
      const [fr, fg, fb] = s.fog.color;
      gl.clearColor(fr, fg, fb, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(U.vp, false, viewProjection(s.camera, canvas.width / canvas.height));
      gl.uniform2f(U.res, canvas.width, canvas.height);
      gl.uniform3f(U.amb, ...s.ambient);
      gl.uniform3f(U.glow, ...(s.glow ?? [1, 1, 1]));
      gl.uniform3f(U.fogC, fr, fg, fb);
      gl.uniform2f(U.fogR, s.fog.near, s.fog.far);
      gl.uniform1f(U.time, s.time);
      const lp = new Float32Array(MAX_LIGHTS * 3);
      const lc = new Float32Array(MAX_LIGHTS * 3);
      const lr = new Float32Array(MAX_LIGHTS).fill(1);
      s.lights.slice(0, MAX_LIGHTS).forEach((l, i) => {
        lp.set(l.pos, i * 3);
        lc.set(l.color, i * 3);
        lr[i] = l.radius;
      });
      gl.uniform3fv(U.lp, lp);
      gl.uniform3fv(U.lc, lc);
      gl.uniform1fv(U.lr, lr);
      for (const it of items) {
        gl.uniformMatrix4fv(U.model, false, it.model ?? I);
        gl.bindBuffer(gl.ARRAY_BUFFER, it.mesh.buffer);
        for (const [loc, n, off] of attrs) {
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, n, gl.FLOAT, false, STRIDE * 4, off * 4);
        }
        gl.drawArrays(gl.TRIANGLES, 0, it.mesh.count);
      }
    },
    // 컨텍스트를 강제로 버리지 않는다: 같은 캔버스를 StrictMode가 다시 쓴다
    dispose() {
      gl.deleteProgram(prog);
      gl.deleteTexture(tex);
    },
  };
}

// ---------------------------------------------------------------- 고르기·부딪히기 (순수 함수)

export interface Aabb {
  min: V3;
  max: V3;
}

/** 광선이 상자에 닿는 거리. 안 닿으면 null */
export function rayBox(o: V3, d: V3, b: Aabb): number | null {
  let t0 = 0;
  let t1 = Infinity;
  for (const i of [0, 1, 2] as const) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < b.min[i] || o[i] > b.max[i]) return null;
      continue;
    }
    const a = (b.min[i] - o[i]) / d[i];
    const c = (b.max[i] - o[i]) / d[i];
    t0 = Math.max(t0, Math.min(a, c));
    t1 = Math.min(t1, Math.max(a, c));
  }
  return t0 <= t1 ? t0 : null;
}

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** 걷기: 축마다 따로 움직여 벽을 타고 미끄러진다. bounds 안에서, solids 밖에서 */
export function slide(x: number, z: number, dx: number, dz: number, bounds: Rect, solids: readonly Rect[], r = 0.18): [number, number] {
  const free = (px: number, pz: number) =>
    px >= bounds.x0 + r && px <= bounds.x1 - r && pz >= bounds.z0 + r && pz <= bounds.z1 - r &&
    !solids.some((s) => px > s.x0 - r && px < s.x1 + r && pz > s.z0 - r && pz < s.z1 + r);
  const nx = free(x + dx, z) ? x + dx : x;
  const nz = free(nx, z + dz) ? z + dz : z;
  return [nx, nz];
}
