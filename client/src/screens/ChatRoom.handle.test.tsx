import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { ChatRoom, HANDLE_HELP, parseHandleChange } from "./ChatRoom";

afterEach(cleanup);

describe("parseHandleChange", () => {
  it("대화명 명령이 아니면 undefined, 형식이 틀리면 null", () => {
    expect(parseHandleChange("안녕")).toBeUndefined();
    expect(parseHandleChange("/대화명가")).toBeUndefined();
    expect(parseHandleChange("/대화명 철수★")).toBe("철수★");
    expect(parseHandleChange("/NICK 철수")).toBe("철수");
    expect(parseHandleChange("/대화명")).toBeNull();
    expect(parseHandleChange("/대화명 철 수")).toBeNull();
    expect(parseHandleChange("/대화명 " + "가".repeat(13))).toBeNull();
    expect(parseHandleChange("/대화명 " + "가".repeat(11) + "★")).toBe("가".repeat(11) + "★");
  });
});

it("/대화명으로 바꾸면 서버에 보내고 회원 목록과 내 이름이 바뀐다. 대화로는 보내지 않는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const created = vi.spyOn(api, "createSession");
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <ChatRoom />
    </GameProvider>,
  );
  // GameProvider가 세션을 만든 뒤에 가입하고 대화방에 들어간다
  await waitFor(() => expect(created).toHaveBeenCalled());
  await act(async () => {
    await created.mock.results[0]!.value;
    await api.action({ type: "signup", real_name: "김철수", handle: "철수" });
    await api.action({ type: "move", screen: "main_menu" });
    await api.action({ type: "move", screen: "chat_room" });
  });
  const spy = vi.spyOn(api, "action");
  const chat = vi.spyOn(api, "sendMessage");
  const input = screen.getByLabelText("입력");
  const send = (v: string) =>
    act(async () => {
      fireEvent.change(input, { target: { value: v } });
      fireEvent.submit(input.closest("form")!);
    });
  await send("/대화명");
  expect(screen.getByText(HANDLE_HELP)).toBeTruthy();
  await send("/대화명 철수★");
  expect(spy).toHaveBeenCalledWith({ type: "change_handle", handle: "철수★" });
  await waitFor(() => expect(screen.getByText("*** 대화명이 철수★(으)로 바뀌었습니다 ***")).toBeTruthy());
  expect(document.body.textContent).toContain("철수★");
  expect(chat).not.toHaveBeenCalled();
});
