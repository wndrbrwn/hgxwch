import type { ApiClient } from "./api/client";
import { GameProvider, useGame, type Timing } from "./game/GameProvider";
import { CrtOverlay } from "./fx/CrtOverlay";
import { ScreenRouter } from "./screens/ScreenRouter";

function FxLayer() {
  const { timing } = useGame();
  return <CrtOverlay intensity={timing.fx} />;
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
