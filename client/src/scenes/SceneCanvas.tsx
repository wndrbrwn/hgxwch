// 로우폴리 장면 하나를 그리는 캔버스. 장면 내용은 SceneDef가 갖고, 여기서는 시계와 엔진만 돌린다.
// 캠코더 영상처럼 초당 15장으로 끊어 그린다. WebGL을 못 쓰면 fallback을 보인다.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Atlas, createEngine, type Engine, type Mat4, type Mesh, type Scene } from "../room3d/engine";

export interface SceneFrame {
  scene: Scene;
  items: { mesh: Mesh; model?: Mat4 }[];
}
/** build는 한 번, frame은 매 장. t는 장면을 연 뒤 초 */
export interface SceneDef {
  build(engineMesh: Engine["mesh"], atlas: Atlas): (t: number, dt: number) => SceneFrame;
  /** 텍스처 글자가 쓰는 글꼴을 기다린다 */
  prepaint(atlas: Atlas): void;
}

export const SCENE_FPS = 15;
export const SIGN_FONT = '"NeoDunggeunmo", "HgxSymbols", "GulimChe", monospace';

export function SceneCanvas(props: { def: SceneDef; className?: string; label: string; fallback?: ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const { def } = props;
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
      const frame = def.build((b) => eng.mesh(b), atlas);
      const size = () => eng.resize(canvas.clientWidth, canvas.clientHeight);
      const t0 = performance.now();
      let last = -1;
      let prev = 0;
      const loop = (now: number) => {
        raf = requestAnimationFrame(loop);
        // CPU로 그리는 기계에서는 장 수를 줄여 글자 입력과 서버 이벤트가 밀리지 않게 한다
        const fps = eng.light ? SCENE_FPS / 5 : SCENE_FPS;
        const n = Math.floor(((now - t0) / 1000) * fps);
        if (n === last || document.hidden) return;
        last = n;
        size();
        const t = n / fps;
        const f = frame(t, Math.min(0.2, t - prev));
        prev = t;
        eng.draw(f.scene, f.items);
      };
      raf = requestAnimationFrame(loop);
    };
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (fonts?.load) void fonts.load('16px "NeoDunggeunmo"', "가").then(start, start);
    else start();
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      engine?.dispose();
    };
  }, [def]);
  if (failed) return <>{props.fallback ?? null}</>;
  return <canvas ref={ref} className={props.className} role="img" aria-label={props.label} />;
}
