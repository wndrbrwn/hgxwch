import { useEffect, useState } from "react";
import type { ApiClient } from "./api/client";
import { GameProvider, useGame, type Timing } from "./game/GameProvider";
import { CrtOverlay } from "./fx/CrtOverlay";
import { fxBoost } from "./fx/crt";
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

export function App(props: { api: ApiClient; timing?: Partial<Timing> }) {
  return (
    <GameProvider api={props.api} timing={props.timing}>
      <main className="term">
        <ScreenRouter />
      </main>
      <FxLayer />
    </GameProvider>
  );
}
