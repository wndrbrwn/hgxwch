import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { ChatRoom } from "./ChatRoom";

afterEach(cleanup);

it("대화방에서 지운 문장을 입력 흔적으로 보내고, 보낸 문장은 지운 것으로 치지 않는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: true });
  const spy = vi.spyOn(api, "action");
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <ChatRoom />
    </GameProvider>,
  );
  const input = screen.getByLabelText("입력");
  const set = (v: string) => act(async () => void fireEvent.change(input, { target: { value: v } }));
  await set("안녕하");
  await set("");
  const traces = () => spy.mock.calls.map((c) => c[0]).filter((a) => a.type === "input_trace");
  expect(traces()).toHaveLength(1);
  expect(traces()[0]).toMatchObject({ deleted_text: "안녕하" });

  await set("ㅋㅋㅋ");
  await act(async () => void fireEvent.submit(input.closest("form")!));
  expect(traces()).toHaveLength(2);
  expect(traces()[1]).not.toHaveProperty("deleted_text");
});
