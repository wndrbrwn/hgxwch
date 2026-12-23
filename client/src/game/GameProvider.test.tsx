import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { ApiError } from "../api/client";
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

it("메인 메뉴 0. 접속 종료는 다음 밤으로 넘기고, 모뎀 화면에 밤 끝 독백을 보인다", async () => {
  class NightApi extends MockApiClient {
    override async advance() {
      const r = await super.advance();
      return { ...r, monologue: ["행운의 편지라니."], state: { ...r.state, night: "n2" } };
    }
  }
  const api = new NightApi({ delayMs: 0, random: () => 0 });
  const advance = vi.spyOn(api, "advance");
  const { MainMenu } = await import("../screens/MainMenu");
  const { Modem } = await import("../screens/Modem");
  function Screen() {
    const { state, act: send, move } = useGame();
    const s = state.session?.screen;
    return (
      <div>
        <button onClick={() => void send({ type: "signup", real_name: "김철수", handle: "철수" }).then(() => move("main_menu"))}>in</button>
        {s === "main_menu" && <MainMenu />}
        {s === "modem" && <Modem />}
        <span data-testid="s">{s}</span>
      </div>
    );
  }
  render(
    <GameProvider api={api} timing={{ modemMs: 60_000, typeCps: 0, fx: 0 }}>
      <Screen />
    </GameProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("s").textContent).toBe("member_check"));
  await act(async () => screen.getByText("in").click());
  await waitFor(() => expect(screen.getByTestId("s").textContent).toBe("main_menu"));
  // Esc는 밤을 끝내지 않는다
  expect(screen.queryByRole("button", { name: "뒤로" })).toBeNull();
  await act(async () => screen.getByText(/0\. 접속 종료/).click());
  await waitFor(() => expect(screen.getByTestId("s").textContent).toBe("modem"));
  expect(advance).toHaveBeenCalledTimes(1);
  expect(document.body.textContent).toContain("행운의 편지라니.");
  // 지난 밤이 끝난 내 방 정지 화면 (1막 밤 → room_n1)
  expect(screen.getByLabelText("정지 화면").querySelector("img")?.getAttribute("src")).toContain("room_n1");
});

it("접속 종료가 가로막히면 대화방으로 돌아와 있다", async () => {
  class HeldApi extends MockApiClient {
    override async advance(): Promise<never> {
      throw new ApiError(409, { code: "quit_interrupted", message: "" });
    }
    override async action(a: GameAction): Promise<ActionResult> {
      const res = await super.action(a);
      if (a.type !== "move" || a.screen !== "club") return res;
      return { ...res, events: [...res.events, { type: "event", event_id: "ev_222", step: "system_msg", text: "*** 은하수 님이 입장하셨습니다 ***" }] };
    }
  }
  const { MainMenu } = await import("../screens/MainMenu");
  function Screen() {
    const { state, act: send, move } = useGame();
    const s = state.session?.screen;
    return (
      <div>
        <button onClick={() => void send({ type: "signup", real_name: "김철수", handle: "철수" }).then(() => move("main_menu"))}>in</button>
        {s === "main_menu" && <MainMenu />}
        <span data-testid="s">{s}</span>
        <span data-testid="log">{state.log.map((l) => ("text" in l ? l.text : "")).join("|")}</span>
      </div>
    );
  }
  render(
    <GameProvider api={new HeldApi({ delayMs: 0, random: () => 0 })} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Screen />
    </GameProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("s").textContent).toBe("member_check"));
  await act(async () => screen.getByText("in").click());
  await waitFor(() => expect(screen.getByTestId("s").textContent).toBe("main_menu"));
  await act(async () => screen.getByText(/0\. 접속 종료/).click());
  await waitFor(() => expect(screen.getByTestId("s").textContent).toBe("chat_room"));
  expect(screen.getByTestId("log").textContent).toContain("은하수 님이 입장하셨습니다");
});

it("모뎀에서 접속하지 못하면 BUSY를 보이고 다시 건다", async () => {
  vi.useFakeTimers();
  const { Modem, REDIAL_MS } = await import("../screens/Modem");
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const action = vi.spyOn(api, "action").mockRejectedValue(new TypeError("network"));
  render(
    <GameProvider api={api} timing={{ modemMs: 100, typeCps: 0, fx: 0 }}>
      <Modem />
    </GameProvider>,
  );
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(document.body.textContent).toContain("BUSY");
  const n = action.mock.calls.length;
  await act(() => vi.advanceTimersByTimeAsync(REDIAL_MS));
  expect(action.mock.calls.length).toBeGreaterThan(n);
  vi.useRealTimers();
});

it("접속 연출은 Enter로 건너뛴다. 여러 번 눌러도 한 번만 건다", async () => {
  vi.useFakeTimers();
  const { Modem } = await import("../screens/Modem");
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const action = vi.spyOn(api, "action").mockRejectedValue(new TypeError("network"));
  render(
    <GameProvider api={api} timing={{ modemMs: 60_000, typeCps: 0, fx: 0 }}>
      <Modem />
    </GameProvider>,
  );
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(action).not.toHaveBeenCalled();
  const press = (repeat = false) => act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat })));
  await press(true);
  expect(action).not.toHaveBeenCalled();
  await press();
  await press();
  expect(action).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});

it("첫 접속이 안 되면 다시 걸어서 게임을 연다", async () => {
  vi.useFakeTimers();
  const { START_RETRY_MS } = await import("./GameProvider");
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = vi.spyOn(api, "createSession").mockRejectedValueOnce(new TypeError("network"));
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Probe />
    </GameProvider>,
  );
  await act(() => vi.advanceTimersByTimeAsync(START_RETRY_MS[0] - 100));
  expect(screen.getByTestId("where").textContent).toMatch(/^- /);
  await act(() => vi.advanceTimersByTimeAsync(200));
  expect(create).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId("where").textContent).toMatch(/^member_check/);
  vi.useRealTimers();
});

it("접속 종료를 두 번 눌러도 밤은 한 번만 넘어간다", async () => {
  const api = new MockApiClient({ delayMs: 5, random: () => 0 });
  const advance = vi.spyOn(api, "advance");
  let game!: ReturnType<typeof useGame>;
  function Grab() {
    game = useGame();
    return null;
  }
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Grab />
    </GameProvider>,
  );
  await waitFor(() => expect(game.state.session).not.toBeNull());
  await act(async () => {
    const both = await Promise.all([game.advance(), game.advance()]);
    expect(both[0]).toBe(both[1]);
  });
  expect(advance).toHaveBeenCalledTimes(1);
});

it("지난밤에 늦게 오던 답은 다음 밤 화면에 찍히지 않고, 오류로 알리지도 않는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  let late!: () => void;
  vi.spyOn(api, "sendMessage").mockImplementation(async function* () {
    await new Promise<void>((r) => (late = r));
    yield { type: "npc_message", handle: "0000", channel: "room", message_id: "m1", chunk: "늦은 답", done: true } as never;
  });
  vi.spyOn(api, "advance").mockImplementation(async () => ({ state: { ...(await api.getState()), night: "n2" }, monologue: ["독백"] }) as never);
  let game!: ReturnType<typeof useGame>;
  function Grab() {
    game = useGame();
    return null;
  }
  render(
    <GameProvider api={api}>
      <Grab />
    </GameProvider>,
  );
  await waitFor(() => expect(game.state.session).toBeTruthy());
  await act(async () => void game.say("안녕하세요"));
  await act(async () => void (await game.advance()));
  await act(async () => late());
  expect(game.state.log.map((l) => ("text" in l ? l.text : ""))).toEqual(["독백"]);
  // 새 밤의 답은 그대로 온다
  await act(async () => void game.say("저 왔어요"));
  await act(async () => late());
  expect(game.state.log.at(-1)).toMatchObject({ kind: "npc", text: "늦은 답" });
});

describe("밤을 넘기라는 요청의 답이 끊겼을 때", () => {
  const setup = async (reached: boolean) => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const real = api.getState.bind(api);
    const server = { night: "n1", down: false };
    vi.spyOn(api, "getState").mockImplementation(async () => {
      if (server.down) throw new TypeError("fetch failed");
      return { ...(await real()), night: server.night } as never;
    });
    const advance = vi.spyOn(api, "advance").mockImplementation(async () => {
      if (advance.mock.calls.length > 1) {
        server.night = `n${Number(server.night[1]) + 1}`;
        return { state: await api.getState(), monologue: [] } as never;
      }
      if (reached) server.night = "n2";
      server.down = lineDown;
      throw new TypeError("fetch failed");
    });
    let lineDown = false;
    let game!: ReturnType<typeof useGame>;
    function Grab() {
      game = useGame();
      return null;
    }
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <GameProvider api={api}>
        <Grab />
      </GameProvider>,
    );
    await waitFor(() => expect(game.state.session).toBeTruthy());
    const press = async () => {
      let r = "";
      await act(async () => void (r = await game.advance()));
      return r;
    };
    return { press, advance, server, cut: () => (lineDown = true), night: () => game.state.session?.night };
  };

  it("서버가 이미 넘겼으면 그 밤으로 맞춘다", async () => {
    const t = await setup(true);
    expect(await t.press()).toBe("next");
    expect(t.night()).toBe("n2");
    expect(t.advance).toHaveBeenCalledTimes(1);
  });

  it("바로 확인하지 못했으면 다시 누를 때 먼저 확인해서, 밤을 건너뛰지 않는다", async () => {
    const t = await setup(true);
    t.cut();
    expect(await t.press()).toBe("no");
    t.server.down = false;
    expect(await t.press()).toBe("next");
    expect(t.night()).toBe("n2");
    expect(t.advance).toHaveBeenCalledTimes(1);
  });

  it("서버에 닿지 않았으면 다시 눌러 넘긴다", async () => {
    const t = await setup(false);
    expect(await t.press()).toBe("no");
    expect(await t.press()).toBe("next");
    expect(t.night()).toBe("n2");
    expect(t.advance).toHaveBeenCalledTimes(2);
  });
});
