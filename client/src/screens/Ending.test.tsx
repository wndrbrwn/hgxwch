import { cleanup, render, screen } from "@testing-library/react";
import type { SessionState } from "../api/types";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { NOTICE } from "../text/front";
import { Ending } from "./Ending";

afterEach(cleanup);

// Provider가 세션을 직접 만들므로, 만들어 돌려주는 상태를 바꿔서 넣는다
const show = (patch: Partial<SessionState>) => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    return { ...res, state: { ...res.state, ...patch } };
  });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Ending />
    </GameProvider>,
  );
};

it("서비스 종료 공지가 나온다", async () => {
  show({ ending: "A" });
  expect(await screen.findByText(NOTICE)).toBeTruthy();
  expect(screen.queryByText(/탈퇴일/)).toBeNull();
});

it("배드 엔딩은 회원 목록에 내 이름 옆만 탈퇴일이 찍힌다", async () => {
  show({ ending: "bad", handle: "나그네" });
  expect(await screen.findByText("나그네 탈퇴일 1999.12.30")).toBeTruthy();
});

it("서버 에필로그가 같은 공지를 보냈으면 두 번 찍지 않는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    return { ...res, state: { ...res.state, ending: "A", connected: true } };
  });
  vi.spyOn(api, "events").mockImplementation(async function* () {
    yield { type: "event", event_id: "e", step: "system_msg", text: `*** ${NOTICE} ***` } as never;
    yield { type: "event", event_id: "e", step: "system_msg", text: "*** 대화방 3 ***" } as never;
  });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Ending />
    </GameProvider>,
  );
  // 서버가 보낸 공지 줄 뒤의 줄까지 온 다음: 공지는 틀 안에 한 번만, 아래 글줄에는 없다 (두 줄 사이가 비지 않는다)
  await screen.findByText("*** 대화방 3 ***");
  const notices = screen.getAllByText(new RegExp(NOTICE));
  expect(notices).toHaveLength(1);
  expect(screen.getByRole("log").textContent).not.toContain(NOTICE);
});

it("에필로그가 조용해지면 아무 키로 크레딧, 크레딧은 NO CARRIER로 끝나고 AI라는 말이 없다", async () => {
  const { fireEvent } = await import("@testing-library/react");
  const { CREDIT_LINES } = await import("../text/ending");
  show({ ending: "A" });
  await screen.findByText("[ 아무 키나 누르십시오 ]");
  fireEvent.keyDown(window, { key: "a", repeat: true });
  expect(document.querySelector(".credits")).toBeNull(); // 누르고 있던 키로는 넘어가지 않는다
  fireEvent.keyDown(window, { key: "a" });
  // 공지 → 마지막 접속 → 크레딧
  expect((await screen.findByLabelText("마지막 접속")).textContent).toContain("왔어? 기다렸는데.");
  await screen.findByText("[ 아무 키나 누르십시오 ]");
  fireEvent.keyDown(window, { key: "a" });
  const credits = await screen.findByLabelText("크레딧");
  expect(credits.textContent).toContain("HGXWCH");
  expect(credits.querySelector(".credits-text")?.textContent?.trim().endsWith("NO CARRIER")).toBe(true);
  // 다 찍히면 처음 화면으로 돌아갈 수 있다
  expect(await screen.findByText("[ 아무 키나 누르십시오 ]")).toBeTruthy();
  expect(CREDIT_LINES.join("\n")).not.toMatch(/AI|LLM|챗봇|인공지능/);
});

it("효과가 켜져 있으면 크레딧 줄이 하나씩 늘어난다", async () => {
  vi.useFakeTimers();
  const { act, render: r } = await import("@testing-library/react");
  const { Credits, CREDIT_STEP_MS } = await import("./Credits");
  const { CREDIT_LINES } = await import("../text/ending");
  const { container } = r(<Credits fx={1} />);
  expect(container.querySelectorAll(".credits-text > div")).toHaveLength(0);
  const step = () => act(() => void vi.advanceTimersByTime(CREDIT_STEP_MS));
  step();
  step();
  expect(container.querySelectorAll(".credits-text > div")).toHaveLength(2);
  for (let i = 0; i < CREDIT_LINES.length; i++) step();
  expect(container.querySelectorAll(".credits-text > div")).toHaveLength(CREDIT_LINES.length);
  vi.useRealTimers();
});
