import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../App";
import { MockApiClient } from "../api/mock/server";
import type { SessionState } from "../api/types";
import { lineOf, phoneBill, type PhoneLine } from "./phone";
import { initialGameState, reduce } from "./state";

afterEach(cleanup);

const withLine = (line: PhoneLine, over: Partial<SessionState> = {}) =>
  ({ session_id: "s", night: "n1", game_clock: "1999-12-27T23:10:00", screen: "chat_room", connected: true, letters: [], ...over, line }) as unknown as SessionState;
const patch = (line: PhoneLine) => ({ type: "sse", event: { type: "state_patch", patch: { line } } }) as never;

it("도수를 요금으로 바꾼다", () => {
  expect(phoneBill(null)).toBe("");
  expect(phoneBill({ units: 0, state: "open" })).toBe("");
  expect(phoneBill({ units: 3, state: "open" })).toBe("전화 135원");
  expect(phoneBill({ units: 30, state: "open" })).toBe("전화 1,350원");
});

it("선이 끊긴 순간에만 한 줄 남기고, 같은 상태가 다시 와도 되풀이하지 않는다", () => {
  const count = (s: typeof initialGameState) => s.log.filter((l) => l.kind === "carrier").length;
  let s = reduce(initialGameState, { type: "session", session: withLine({ units: 5, state: "open" }) });
  s = reduce(s, patch({ units: 6, state: "open" }));
  expect(lineOf(s.session)?.units).toBe(6);
  expect(count(s)).toBe(0);
  s = reduce(s, patch({ units: 7, state: "no_carrier" }));
  s = reduce(s, patch({ units: 7, state: "no_carrier" }));
  expect(count(s)).toBe(1);
  expect(s.session?.connected).toBe(true);
  // 이미 끊긴 채로 이어서 접속하면 찍지 않는다. 메뉴에서 끊겨도 찍을 줄이 없다
  expect(count(reduce(initialGameState, { type: "session", session: withLine({ units: 7, state: "no_carrier" }) }))).toBe(0);
  const menu = reduce(initialGameState, { type: "session", session: withLine({ units: 5, state: "open" }, { screen: "main_menu" }) });
  expect(count(reduce(menu, patch({ units: 6, state: "no_carrier" })))).toBe(0);
});

const send = async (text: string) => {
  const input = screen.getByLabelText("입력");
  await act(async () => {
    fireEvent.change(input, { target: { value: text } });
    fireEvent.submit(input.closest("form")!);
  });
};

it("대화 중에 선이 끊겨도 대화방에 남아 계속 말할 수 있고, 요금이 상태 줄에 보인다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(<App api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }} />);
  await screen.findByLabelText("입력");
  await send("김철수");
  await send("철수");
  await screen.findByText("누리넷 메인 메뉴", { exact: false });
  await send("1");
  await send("3");
  await vi.waitFor(() => expect(document.querySelector("[data-screen=chat_room]")).not.toBeNull());
  const lines: PhoneLine[] = [{ units: 9, state: "open" }, { units: 10, state: "no_carrier" }];
  const said = vi.spyOn(api, "sendMessage").mockImplementation(async function* () {
    const line = lines.shift();
    if (line) yield { type: "state_patch", patch: { line } } as never;
  });
  await send("안녕하세요");
  await screen.findByText("전화 405원");
  expect(screen.queryByText("NO CARRIER")).toBeNull();
  await send("들려요?");
  await screen.findByText("NO CARRIER");
  await screen.findByText("전화 450원");
  expect(document.querySelector("[data-screen=chat_room]")).not.toBeNull();
  await send("아직 있어요");
  expect(said).toHaveBeenCalledTimes(3);
});
