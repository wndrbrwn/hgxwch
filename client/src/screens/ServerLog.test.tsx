import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { Archive } from "./Archive";
import { monthLabel, toMonth } from "./ServerLog";

afterEach(cleanup);

it("달 표기와 입력 해석", () => {
  expect(monthLabel("1997-12")).toBe("97/12");
  const months = ["1997-11", "1998-01"];
  expect(toMonth("2", months)).toBe("1998-01");
  expect(toMonth("3", months)).toBeNull();
  expect(toMonth("1997-12", months)).toBe("1997-12");
  expect(toMonth("97/12", months)).toBe("1997-12");
  expect(toMonth("99/12", months)).toBe("1999-12");
  expect(toMonth("열어", months)).toBeNull();
});

function mockAtAct(n: number) {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    (api as unknown as { state: { act: number } }).state.act = n;
    return { ...res, state: { ...res.state, act: n } };
  });
  return api;
}

const type = async (v: string) => {
  const input = screen.getByLabelText("입력");
  await act(async () => {
    fireEvent.change(input, { target: { value: v } });
    fireEvent.submit(input.closest("form")!);
  });
};

it("1~2막 자료실에는 서버 로그가 없다", async () => {
  render(
    <GameProvider api={mockAtAct(2)} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Archive />
    </GameProvider>,
  );
  await waitFor(() => expect(document.body.textContent).toContain("3. 동생방.avi"));
  expect(document.body.textContent).not.toContain("서버 로그");
});

it("3막: 달 목록을 보고, 목록에 없는 1997년 12월을 열면 기록이 없다고만 나온다", async () => {
  const api = mockAtAct(3);
  const spy = vi.spyOn(api, "action");
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Archive />
    </GameProvider>,
  );
  await waitFor(() => expect(document.body.textContent).toContain("5. 누리넷 서버 로그"));
  await type("5");
  await waitFor(() => expect(document.body.textContent).toContain("97/11  접속 기록 398건"));
  expect(document.body.textContent).not.toContain("97/12");

  await type("1997-12");
  await waitFor(() => expect(document.body.textContent).toContain("[97/12] 기록이 없습니다."));
  expect(spy).toHaveBeenCalledWith({ type: "view_server_logs", month: "1997-12" });

  await type("2");
  await waitFor(() => expect(document.body.textContent).toContain("[97/11] 접속 기록 398건"));

  await type("0");
  await waitFor(() => expect(document.body.textContent).toContain("1. 런던.wav"));
});
