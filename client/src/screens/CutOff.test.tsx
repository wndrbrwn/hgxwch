import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../App";
import { MockApiClient } from "../api/mock/server";

afterEach(cleanup);

const send = async (text: string) => {
  const input = screen.getByLabelText("입력");
  await act(async () => {
    fireEvent.change(input, { target: { value: text } });
    fireEvent.submit(input.closest("form")!);
  });
};

it("대화하다 서버가 접속을 끊으면 NO CARRIER를 보이고, 번호를 골라야 다음 밤으로 간다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(<App api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }} />);
  await screen.findByLabelText("입력");
  await send("김철수");
  await send("철수");
  await screen.findByText("누리넷 메인 메뉴", { exact: false });
  await send("1");
  await send("3");
  await vi.waitFor(() => expect(document.querySelector("[data-screen=chat_room]")).not.toBeNull());
  vi.spyOn(api, "sendMessage").mockImplementation(async function* () {
    yield { type: "state_patch", patch: { connected: false } } as never;
  });
  const advance = vi.spyOn(api, "advance");
  await send("저는 김철수예요");
  await screen.findByText("NO CARRIER");
  expect(document.body.textContent).toContain("저는 김철수예요"); // 끊기기 전 대화는 남아 있다
  await send("왜 끊겨");
  expect(advance).not.toHaveBeenCalled();
  await send("1");
  expect(advance).toHaveBeenCalledTimes(1);
});
