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
  expect(toMonth("97/13", months)).toBeNull();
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

it("달 목록은 한 쪽에 한 해씩. 다음으로 넘기면 번호는 이어지고, 년-월로 열면 그 해 쪽으로 간다", async () => {
  const api = mockAtAct(3);
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Archive />
    </GameProvider>,
  );
  await waitFor(() => expect(document.body.textContent).toContain("5. 누리넷 서버 로그"));
  await type("5");
  await waitFor(() => expect(document.body.textContent).toContain("[97년 1/2쪽]"));
  expect(document.body.textContent).not.toContain("98/01");
  await type("다음");
  await waitFor(() => expect(document.body.textContent).toContain(" 3. 98/01  접속 기록 351건"));
  expect(document.body.textContent).not.toContain("97/11");
  await type("다음");
  await waitFor(() => expect(document.body.textContent).toContain("마지막 쪽입니다."));
  await type("1997-10");
  await waitFor(() => expect(document.body.textContent).toContain("[97년 1/2쪽]"));
});

it("목록을 받다가 연결이 끊기면 거절로 보이지 않고, 다시 치면 목록이 온다", async () => {
  const api = mockAtAct(3);
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Archive />
    </GameProvider>,
  );
  await waitFor(() => expect(document.body.textContent).toContain("5. 누리넷 서버 로그"));
  const spy = vi.spyOn(api, "action").mockRejectedValue(new TypeError("Failed to fetch"));
  await type("5");
  await waitFor(() => expect(document.querySelector("[role=status]")).not.toBeNull());
  expect(document.body.textContent).not.toContain("접근할 수 없습니다.");
  spy.mockRestore();
  await type("1");
  await waitFor(() => expect(document.body.textContent).toContain("97/11  접속 기록 398건"));
  await type("999");
  expect(document.body.textContent).toContain("없는 번호입니다.");
});
