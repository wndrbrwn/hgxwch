import { cleanup, render, screen } from "@testing-library/react";
import type { SessionState } from "../api/types";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { Ending, NOTICE } from "./Ending";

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
  });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Ending />
    </GameProvider>,
  );
  await screen.findByText(`*** ${NOTICE} ***`);
  expect(screen.getAllByText(new RegExp(NOTICE))).toHaveLength(1);
});
