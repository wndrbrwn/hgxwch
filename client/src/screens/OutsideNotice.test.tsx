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

it("게임 밖 안내는 화면을 옮겨도 남아 있고, 닫기를 눌러야 사라진다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(<App api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }} />);
  await screen.findByLabelText("입력");
  await send("김철수");
  await send("철수");
  await screen.findByText("누리넷 메인 메뉴", { exact: false });
  await send("1");
  await send("3");
  await vi.waitFor(() => expect(document.querySelector("[data-screen=chat_room]")).not.toBeNull());
  expect(document.querySelector(".outside")).toBeNull();
  const text = "[게임 밖 안내] 자살예방상담전화 109";
  vi.spyOn(api, "sendMessage").mockImplementation(async function* () {
    yield { type: "system", text } as never;
  });
  await send("힘들어요");
  await vi.waitFor(() => expect(screen.getByRole("alert").textContent).toContain(text));
  // 대화 줄에도 흐리지 않게 남는다
  expect([...screen.getByRole("log").querySelectorAll(".sys:not(.quiet)")].map((x) => x.textContent)).toContain(text);
  await send("/q");
  await vi.waitFor(() => expect(document.querySelector("[data-screen=club]")).not.toBeNull());
  expect(screen.getByRole("alert").textContent).toContain("109");
  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  expect(document.querySelector(".outside")).toBeNull();
});
