import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import type { SessionState } from "../api/types";
import { GameProvider } from "../game/GameProvider";
import { DawnArchive, logFileName, logLine } from "./DawnArchive";

afterEach(cleanup);

it("파일 이름과 로그 줄을 당시 모양으로", () => {
  expect(logFileName("log_971221_0115")).toBe("971221_0115.LOG");
  expect(logFileName("log_f_980305")).toBe("980305.LOG");
  expect(logLine("물고기자리: 다들 잘 들어갔어?")).toBe("[물고기자리] 다들 잘 들어갔어?");
  expect(logLine("그냥 줄")).toBe("그냥 줄");
});

function setup(ids?: string[]) {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    // 디스켓 이벤트로 주소를 알게 된 상태 (mock 내부 세션에 직접)
    (api as unknown as { state: SessionState }).state.unlocked_areas.push("dawn_archive");
    return res;
  });
  const real = api.action.bind(api);
  const spy = vi.spyOn(api, "action");
  if (ids) {
    spy.mockImplementation(async (a) => (a.type === "list_logs" ? { accepted: true, events: [], log_ids: ids } : real(a)));
  }
  const exit = vi.fn();
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <DawnArchive onExit={exit} />
    </GameProvider>,
  );
  const type = async (t: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: t } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  return { spy, exit, type };
}

it("비밀번호(서버 판정) 뒤에 서버가 준 목록, 번호로 열고 0으로 목록·자료실로 돌아간다", async () => {
  const { spy, exit, type } = setup();
  await screen.findByText("비밀번호를 입력하세요.");
  await type("1111");
  await screen.findByText("비밀번호가 맞지 않습니다.");
  await type("0412");
  await screen.findByText(/971118\.LOG/);
  expect(spy).toHaveBeenCalledWith({ type: "list_logs" });
  expect(screen.getByText(/980305\.LOG/)).toBeTruthy();
  await type("2");
  expect(spy).toHaveBeenCalledWith({ type: "open_log", log_id: "log_971219_notice" });
  await waitFor(() => expect(screen.getByRole("log").textContent).toContain("[0000] 정모 공지 ※"));
  await type("0");
  await screen.findByText(/971118\.LOG/);
  await type("0");
  expect(exit).toHaveBeenCalled();
});

it("파일이 10개를 넘으면 다음/이전으로 쪽을 넘기고 번호는 이어진다", async () => {
  const ids = Array.from({ length: 21 }, (_, i) => `log_f_9801${String(i + 1).padStart(2, "0")}`);
  const { spy, type } = setup(ids);
  await screen.findByText("비밀번호를 입력하세요.");
  await type("0412");
  await screen.findByText(/980101\.LOG/);
  expect(screen.queryByText(/980111\.LOG/)).toBeNull();
  await type("이전");
  await screen.findByText("첫 쪽입니다.");
  await type("다음");
  await screen.findByText(/980111\.LOG/);
  expect(screen.getByText(/\[2\/3쪽\]/)).toBeTruthy();
  await type("11");
  expect(spy).toHaveBeenCalledWith({ type: "open_log", log_id: "log_f_980111" });
});

it("목록을 받다가 연결이 끊기면 다시 쳐서 받는다. 없는 번호와 모르는 명령에는 대답한다", async () => {
  const { spy, type } = setup();
  await screen.findByText(/비밀번호를 입력하세요|LOG/);
  const real = spy.getMockImplementation();
  let down = true;
  const base = MockApiClient.prototype.action;
  spy.mockImplementation(async function (this: MockApiClient, a) {
    if (a.type === "list_logs" && down) throw new TypeError("Failed to fetch");
    return real ? real(a) : base.call(spy.mock.contexts[0] as MockApiClient, a);
  });
  await type("0412");
  await waitFor(() => expect(spy).toHaveBeenCalledWith({ type: "list_logs" }));
  expect(screen.queryByText(/LOG/)).toBeNull();
  down = false;
  await type("1");
  await screen.findByText(/971118\.LOG/);
  await type("99");
  expect(screen.getByText("없는 번호입니다.")).toBeTruthy();
  await type("안녕");
  expect(screen.getByText("명령을 확인하십시오.")).toBeTruthy();
});
