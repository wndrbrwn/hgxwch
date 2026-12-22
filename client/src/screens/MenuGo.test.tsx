import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import type { SessionState } from "../api/types";
import { GameProvider, useGame } from "../game/GameProvider";
import { Club } from "./Club";

afterEach(cleanup);

class AreaApi extends MockApiClient {
  areas: string[] = [];
  override async getState(): Promise<SessionState> {
    return { ...(await super.getState()), unlocked_areas: this.areas };
  }
}

function Probe() {
  const { state, act: send, move } = useGame();
  return (
    <div>
      <button onClick={() => void send({ type: "signup", real_name: "김철수", handle: "철수" }).then(() => move("main_menu")).then(() => move("club"))}>
        in
      </button>
      <span data-testid="s">{state.session?.screen}</span>
      {state.session?.screen === "club" && <Club />}
    </div>
  );
}

const type = async (text: string) => {
  const input = screen.getByLabelText("입력");
  await act(async () => {
    fireEvent.change(input, { target: { value: text } });
    fireEvent.submit(input.closest("form")!);
  });
};

async function start(areas: string[]) {
  const api = new AreaApi({ delayMs: 0, random: () => 0 });
  api.areas = areas;
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Probe />
    </GameProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("s").textContent).toBe("member_check"));
  await act(async () => screen.getByText("in").click());
  await waitFor(() => expect(screen.getByTestId("s").textContent).toBe("club"));
}

it("주소를 모르면 GO HOME ~galaxy에 '없는 주소입니다.'", async () => {
  await start([]);
  await type("go home ~galaxy");
  expect(document.body.textContent).toContain("없는 주소입니다.");
  expect(screen.getByTestId("s").textContent).toBe("club");
});

it("주소를 알면 GO HOME → 주소 > ~galaxy로 홈페이지에 간다", async () => {
  await start(["homepage_galaxy"]);
  await type("GO HOME");
  expect(document.body.textContent).toContain("주소 >");
  await type("~galaxy");
  await waitFor(() => expect(screen.getByTestId("s").textContent).toBe("homepage"));
});
