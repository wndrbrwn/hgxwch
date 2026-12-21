import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import type { ActionResult, GameAction } from "../api/types";
import { GameProvider, useGame } from "./GameProvider";

afterEach(cleanup);

/** 실서버처럼 대화방 이동 응답에 인원(room)만 patch로 주고 screen은 빼는 mock */
class RoomOnlyPatchApi extends MockApiClient {
  override async action(a: GameAction): Promise<ActionResult> {
    const res = await super.action(a);
    if (a.type !== "move" || a.screen !== "chat_room") return res;
    const room = (await this.getState()).room;
    return { ...res, events: [{ type: "state_patch", patch: { screen: null, room } }] };
  }
}

function Probe() {
  const { state, move, act: send } = useGame();
  const s = state.session;
  return (
    <div>
      <span data-testid="where">{`${s?.screen ?? "-"} ${s?.room?.displayed_count ?? "-"}`}</span>
      <button onClick={() => void send({ type: "signup", real_name: "김철수", handle: "철수" }).then(() => move("main_menu"))}>in</button>
      <button onClick={() => void move("chat_room")}>go</button>
    </div>
  );
}

it("대화방 이동 응답에 screen 없는 room patch만 와도 화면과 인원이 맞는다", async () => {
  const api = new RoomOnlyPatchApi({ delayMs: 0, random: () => 0 });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Probe />
    </GameProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("where").textContent).toMatch(/^member_check/));
  await act(async () => screen.getByText("in").click());
  await waitFor(() => expect(screen.getByTestId("where").textContent).toMatch(/^main_menu/));
  await act(async () => screen.getByText("go").click());
  await waitFor(() => expect(screen.getByTestId("where").textContent).toMatch(/^chat_room \d+$/));
});
