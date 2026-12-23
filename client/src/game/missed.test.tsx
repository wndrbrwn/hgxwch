// 한 일이 서버에 닿지 않았을 때: 어느 화면에서든 입력줄 위에 알리고, 답만 끊긴 이동은 한 것으로 친다
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { MainMenu } from "../screens/MainMenu";
import { Letter } from "../screens/Letter";
import { BAD_COMMAND, NO_SUCH_NUMBER } from "../text/lists";
import { LINE_NOISY, LINE_RETRY } from "../text/line";
import { GameProvider, useGame } from "./GameProvider";

afterEach(cleanup);
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => undefined));

const setup = async (View: () => React.ReactNode) => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  let game!: ReturnType<typeof useGame>;
  function Screen() {
    game = useGame();
    return game.state.session?.handle ? <View /> : null;
  }
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Screen />
    </GameProvider>,
  );
  await waitFor(() => expect(game.state.session).toBeTruthy());
  await act(async () => void (await game.act({ type: "signup", real_name: "김철수", handle: "철수" })));
  await act(async () => void (await game.move("main_menu")));
  const type = async (t: string) => {
    fireEvent.change(screen.getByRole("textbox"), { target: { value: t } });
    await act(async () => void fireEvent.submit(screen.getByRole("textbox").closest("form")!));
  };
  return { api, type, game: () => game };
};

it("메뉴에서 닿지 않으면 알리고, 다음에 닿으면 걷는다. 대화 줄에는 남기지 않는다", async () => {
  const t = await setup(() => <MainMenu />);
  const spy = vi.spyOn(t.api, "action").mockRejectedValue(new TypeError("network"));
  await t.type("1");
  expect(screen.getByRole("status").textContent).toBe(LINE_RETRY);
  expect(t.game().state.session?.screen).toBe("main_menu");
  expect(t.game().state.log.some((l) => "text" in l && l.text === LINE_RETRY)).toBe(false);
  spy.mockRestore();
  await t.type("1");
  expect(screen.queryByRole("status")).toBeNull();
  expect(t.game().state.session?.screen).toBe("club");
});

it("서버는 옮겼는데 답만 끊겼으면 그 화면으로 간다", async () => {
  const t = await setup(() => <MainMenu />);
  const real = t.api.action.bind(t.api);
  vi.spyOn(t.api, "action").mockImplementationOnce(async (a) => {
    await real(a);
    throw new TypeError("network");
  });
  let ok = false;
  await act(async () => void (ok = await t.game().move("club")));
  expect(ok).toBe(true);
  expect(t.game().state.session?.screen).toBe("club");
  expect(t.game().state.missed).toBe(false);
});

it("편지 화면에서도 닿지 않은 것을 알린다", async () => {
  const t = await setup(() => <Letter />);
  vi.spyOn(t.api, "action").mockRejectedValue(new TypeError("network"));
  await t.type("0");
  expect(screen.getByRole("status").textContent).toBe(LINE_RETRY);
});

it("모르는 번호나 명령에는 그렇다고 답한다", async () => {
  const menu = await setup(() => <MainMenu />);
  await menu.type("7");
  expect(screen.getByText(NO_SUCH_NUMBER)).toBeTruthy();
  await menu.type("9");
  expect(screen.queryByText(NO_SUCH_NUMBER)).toBeNull();
  cleanup();
  const letter = await setup(() => <Letter />);
  await letter.type("77");
  expect(screen.getByText(NO_SUCH_NUMBER)).toBeTruthy();
  await letter.type("뭐지");
  expect(screen.getByText(BAD_COMMAND)).toBeTruthy();
});

it("자정에 고른 답이 끊기면 알리고, 다시 고르면 엔딩으로 간다", async () => {
  const t = await setup(() => <MainMenu />);
  const session = { ...t.game().state.session!, screen: "ending" as const, ending: "B" as const };
  const choose = vi.spyOn(t.api, "choose").mockRejectedValueOnce(new TypeError("network")).mockResolvedValueOnce({ ending: "B", scene: [], epilogue: [], state: session } as never);
  const req = { choice: "mc_keep" as const, recipients: [] };
  await act(async () => void (await t.game().choose(req)));
  expect(t.game().state.missed).toBe(true);
  await act(async () => void (await t.game().choose(req)));
  expect(choose).toHaveBeenCalledTimes(2);
  expect(t.game().state.missed).toBe(false);
  expect(t.game().state.session?.ending).toBe("B");
});

it("서버가 받아 준 행동은 뒤이은 상태 읽기가 실패해도 답을 돌려준다", async () => {
  const t = await setup(() => <MainMenu />);
  vi.spyOn(t.api, "action").mockResolvedValue({ accepted: true, events: [] });
  vi.spyOn(t.api, "getState").mockRejectedValue(new TypeError("network"));
  let res: unknown = null;
  await act(async () => void (res = await t.game().act({ type: "accuse", rule_no: 1, author: "none" } as never)));
  expect(res).toEqual({ accepted: true, events: [] });
  expect(t.game().state.missed).toBe(false);
});

it("읽다가 끊긴 편지는 다시 고르거나 아무거나 치면 다시 읽는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    return { ...res, state: { ...res.state, letters: ["v1"] } };
  });
  const get = vi.spyOn(api, "getLetter").mockRejectedValue(new TypeError("network"));
  render(<GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}><Letter /></GameProvider>);
  await screen.findByText(LINE_NOISY);
  for (const [n, t] of [[2, "1"], [3, "읽어"]] as const) {
    fireEvent.change(screen.getByRole("textbox"), { target: { value: t } });
    await act(async () => void fireEvent.submit(screen.getByRole("textbox").closest("form")!));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(n));
    await screen.findByText(LINE_NOISY);
  }
});
