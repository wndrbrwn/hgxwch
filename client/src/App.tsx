import type { ApiClient } from "./api/client";
import { GameProvider, type Timing } from "./game/GameProvider";
import { ScreenRouter } from "./screens/ScreenRouter";

export function App(props: { api: ApiClient; timing?: Partial<Timing> }) {
  return (
    <GameProvider api={props.api} timing={props.timing}>
      <main className="term">
        <ScreenRouter />
      </main>
    </GameProvider>
  );
}
