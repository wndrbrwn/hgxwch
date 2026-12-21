import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import type { SessionState } from "../api/types";
import { GameProvider } from "../game/GameProvider";
import { DawnArchive, logFileName, logLine } from "./DawnArchive";

afterEach(cleanup);

it("파일 이름과 로그 줄을 당시 모양으로", () => {
  expect(logFileName("log_971221_0115")).toBe("971221_0115.LOG");
  expect(logLine("물고기자리: 다들 잘 들어갔어?")).toBe("[물고기자리] 다들 잘 들어갔어?");
  expect(logLine("그냥 줄")).toBe("그냥 줄");
});

it("비밀번호(서버 판정) 뒤에 목록, 번호로 열고 0으로 목록·자료실로 돌아간다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    // 디스켓 이벤트로 주소를 알게 된 상태 (mock 내부 세션에 직접)
    (api as unknown as { state: SessionState }).state.unlocked_areas.push("dawn_archive");
    return res;
  });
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
  await screen.findByText("비밀번호를 입력하세요.");
  await type("1111");
  await screen.findByText("비밀번호가 맞지 않습니다.");
  await type("0412");
  await screen.findByText(/971118\.LOG/);
  await type("2");
  await waitFor(() => expect(screen.getByRole("log").textContent).toContain("[0000] 정모 공지 ※"));
  await type("0");
  await screen.findByText(/971118\.LOG/);
  await type("0");
  expect(exit).toHaveBeenCalled();
});
