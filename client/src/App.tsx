import { useEffect, useRef, useState } from "react";
import type { ApiClient } from "./api/client";
import { GameProvider, useGame, type Timing } from "./game/GameProvider";
import { CrtOverlay } from "./fx/CrtOverlay";
import { AudioEngine } from "./fx/audio";
import { fxBoost } from "./fx/crt";
import { soundGain } from "./game/settings";
import { ScreenRouter } from "./screens/ScreenRouter";

function FxLayer() {
  const { state, timing } = useGame();
  const fx = state.fx;
  const [boost, setBoost] = useState(0);
  // 서버가 fx_ramp를 올리면 정해진 시간 동안 천천히 강도를 더한다
  useEffect(() => {
    if (!fx) return;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const b = fxBoost(fx.to, fx.sec, (now - t0) / 1000);
      setBoost(b);
      if ((now - t0) / 1000 < Math.max(fx.sec, 3)) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [fx]);
  return <CrtOverlay intensity={timing.fx > 0 ? Math.min(1, timing.fx + boost) : 0} />;
}

/** 서버 연출(audio_duck, audio_release, sfx)을 소리로 옮긴다. 첫 입력 뒤에야 소리를 켠다(브라우저 규칙). */
function AudioLayer() {
  const { state, clearSfx, settings } = useGame();
  const base = soundGain(settings.sound);
  const baseRef = useRef(base);
  baseRef.current = base;
  const engine = useRef<AudioEngine | null>(null);
  const prevDuck = useRef(state.duck);
  useEffect(() => {
    const start = () => {
      if (engine.current || typeof AudioContext === "undefined") return;
      engine.current = new AudioEngine(new AudioContext(), baseRef.current);
    };
    window.addEventListener("keydown", start, { once: true });
    window.addEventListener("pointerdown", start, { once: true });
    return () => {
      window.removeEventListener("keydown", start);
      window.removeEventListener("pointerdown", start);
    };
  }, []);
  useEffect(() => {
    const e = engine.current;
    const d = state.duck;
    if (e && d) e.duck(d.layers, d.sec, d.oneByOne);
    else if (e && prevDuck.current && !d) e.release(0, baseRef.current);
    prevDuck.current = d;
  }, [state.duck]);
  // 설정에서 소리를 바꾸면 줄여 둔 상태가 아닐 때만 층 음량을 맞춘다 (연출 중에는 건드리지 않는다)
  useEffect(() => {
    if (engine.current && !state.duck) engine.current.release(0, base);
  }, [base, state.duck]);
  // 효과음 에셋이 들어오기 전까지는 큐만 비운다
  useEffect(() => {
    if (state.sfx.length) clearSfx();
  }, [state.sfx, clearSfx]);
  return null;
}

export function App(props: { api: ApiClient; timing?: Partial<Timing> }) {
  return (
    <GameProvider api={props.api} timing={props.timing}>
      <main className="term">
        <ScreenRouter />
      </main>
      <FxLayer />
      <AudioLayer />
    </GameProvider>
  );
}
