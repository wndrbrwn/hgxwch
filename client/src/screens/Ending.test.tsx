import { cleanup, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { Ending, NOTICE } from "./Ending";

afterEach(cleanup);

const show = async (ending: "A" | "bad" | null) => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const s = await api.createSession({ difficulty: "normal", record_input: true });
  void s;
  // mock 세션에 엔딩 값을 넣는다
  const state = await api.getState();
  state.ending = ending;
  vi.spyOn(api, "getState").mockResolvedValue(state);
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Ending />
    </GameProvider>,
  );
};

it("서비스 종료 공지가 나온다", async () => {
  await show("A");
  expect(await screen.findByText(NOTICE)).toBeTruthy();
  expect(screen.queryByText(/탈퇴일/)).toBeNull();
});

it("배드 엔딩은 회원 목록에 내 이름 옆만 탈퇴일이 찍힌다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: true });
  await api.action({ type: "signup", real_name: "김철수", handle: "나그네" });
  const st = await api.getState();
  vi.spyOn(api, "getState").mockResolvedValue({ ...st, ending: "bad" });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Ending />
    </GameProvider>,
  );
  expect(await screen.findByText("나그네 탈퇴일 1999.12.30")).toBeTruthy();
});
