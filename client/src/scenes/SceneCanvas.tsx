// 로우폴리 장면 하나를 그리는 캔버스. 장면 내용은 SceneDef가 갖고, 여기서는 시계와 엔진만 돌린다.
// 캠코더 영상처럼 초당 15장으로 끊어 그린다. WebGL을 못 쓰면 fallback을 보인다.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { bakeAll, type BakeOpts } from "../room3d/bake";
import { useGlRestore } from "../room3d/glRestore";
import { Atlas, createEngine, type Engine, type Mat4, type Mesh, type MeshBuilder, type Scene } from "../room3d/engine";

const pictures = new Map<string, HTMLImageElement>();
export const sceneImage = (src: string): HTMLImageElement | null => pictures.get(src) ?? null;
const loadPicture = (src: string): Promise<void> =>
  pictures.has(src)
    ? Promise.resolve()
    : new Promise((done) => {
        const img = new Image();
        img.onload = () => {
          pictures.set(src, img);
          done();
        };
        img.onerror = () => done();
        img.src = src;
      });

export const loadPictures = (srcs: readonly string[]): Promise<unknown> => Promise.all(srcs.map(loadPicture));

/** 한 번 구운 것은 다시 굽지 않는다 (같은 방을 컷마다 다시 열 때) */
const baked = new WeakMap<MeshBuilder, Promise<void>>();
function bakeOnce(parts: readonly MeshBuilder[], occluders: readonly MeshBuilder[], opts: BakeOpts): Promise<void> {
  const first = parts[0];
  if (!first) return Promise.resolve();
  const known = baked.get(first);
  if (known) return known;
  const job = bakeAll([...parts, ...occluders.filter((o) => !parts.includes(o))], opts);
  baked.set(first, job);
  return job;
}

export interface SceneFrame {
  scene: Scene;
  items: { mesh: Mesh; model?: Mat4 }[];
}
/** 큰 면의 그림자를 뒤에서 구워, 다 되면 그 자리에 얹는다. 기다리는 동안은 그림자 없이 그린다 */
export type Shade = (parts: readonly { mesh: Mesh; from: MeshBuilder }[], occluders: readonly MeshBuilder[], opts: BakeOpts) => void;
/** build는 한 번, frame은 매 장. t는 장면을 연 뒤 초 */
export interface SceneDef {
  build(engineMesh: Engine["mesh"], atlas: Atlas, shade?: Shade): (t: number, dt: number) => SceneFrame;
  /** 칠하기 전에 불러 둘 그림 주소. 못 불러오면 없이 그린다 (sceneImage가 null) */
  images?: readonly string[];
  /** 텍스처 글자가 쓰는 글꼴을 기다린다 */
  prepaint(atlas: Atlas): void;
}

export const SCENE_FPS = 15;
export const SIGN_FONT = '"NeoDunggeunmo", "HgxSymbols", "GulimChe", monospace';

export function SceneCanvas(props: { def: SceneDef; className?: string; label: string; /** 직접 움직이는 장면은 부드럽게 그린다 */ fps?: number; fallback?: ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const { def, fps = SCENE_FPS } = props;
  const restored = useGlRestore(ref);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let raf = 0;
    let engine: Engine | null = null;
    let dead = false;
    const start = () => {
      if (dead) return;
      const atlas = new Atlas();
      if (!atlas.canvas.getContext("2d")) return setFailed(true);
      def.prepaint(atlas);
      engine = createEngine(canvas, atlas);
      if (!engine) return setFailed(true);
      const eng = engine;
      const frame = def.build((b) => eng.mesh(b), atlas, (parts, occluders, opts) => {
        void bakeOnce(parts.map((x) => x.from), occluders, opts).then(() => {
          if (!dead) for (const x of parts) eng.update(x.mesh, x.from);
        });
      });
      const size = () => eng.resize(canvas.clientWidth, canvas.clientHeight);
      // 첫 장의 시각에서 센다. 장면을 짓느라 멈췄다 오면 첫 장 시각이 지금보다 앞설 수 있다 (시간이 거꾸로 간다)
      let t0 = -1;
      let last = -1;
      let prev = 0;
      let drawnAt = 0;
      let restUntil = 0;
      const loop = (now: number) => {
        raf = requestAnimationFrame(loop);
        if (t0 < 0) t0 = now;
        const n = Math.floor(((now - t0) / 1000) * fps);
        if (drawnAt) {
          // 그리고 난 다음 장이 늦게 왔으면 그만큼 비싼 장면이다. 다른 일이 밀리지 않게 세 배 쉬고 그린다
          const cost = now - drawnAt;
          restUntil = fps === SCENE_FPS && cost > 45 ? now + Math.min(1500, cost * 3) : 0;
          drawnAt = 0;
        }
        if (n === last || document.hidden || now < restUntil) return;
        last = n;
        size();
        const t = n / fps;
        const f = frame(t, Math.max(0, Math.min(0.2, t - prev)));
        prev = t;
        eng.draw(f.scene, f.items);
        drawnAt = now;
      };
      raf = requestAnimationFrame(loop);
    };
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    const wait: Promise<unknown>[] = def.images ? [loadPictures(def.images)] : [];
    if (fonts?.load) wait.push(fonts.load('16px "NeoDunggeunmo"', "가"));
    if (wait.length) void Promise.allSettled(wait).then(start);
    else start();
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      engine?.dispose();
    };
  }, [def, fps, restored]);
  if (failed) return <>{props.fallback ?? null}</>;
  return <canvas ref={ref} className={props.className} role="img" aria-label={props.label} />;
}
