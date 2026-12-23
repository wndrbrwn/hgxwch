import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import type { ActionResult } from "../api/types";
import { GameProvider } from "../game/GameProvider";
import { HANDLE_HELP, NOTHING_SAVED, parseHandleChange } from "../text/chatRoom";
import { ChatRoom } from "./ChatRoom";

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

it("/저장로그는 서버 명령으로 보내고, 돌아온 줄을 대화창에 보인다. 아무것도 안 오면 알린다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const created = vi.spyOn(api, "createSession");
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <ChatRoom />
    </GameProvider>,
  );
  await waitFor(() => expect(created).toHaveBeenCalled());
  await act(async () => void (await created.mock.results[0]!.value));
  // 입력 흔적(input_trace)도 action으로 가므로 명령만 골라 답한다
  const replies: ActionResult[] = [
    { accepted: true, events: [{ type: "event", event_id: "ev_saved_typo_log", step: "text_insert", text: "[저장한 로그]" }] },
    { accepted: true, events: [] },
    { accepted: true, events: [] },
  ];
  const real = api.action.bind(api);
  const spy = vi.spyOn(api, "action").mockImplementation(async (a) => (a.type === "command" ? replies.shift()! : real(a)));
  const input = screen.getByLabelText("입력");
  const send = (v: string) =>
    act(async () => {
      fireEvent.change(input, { target: { value: v } });
      fireEvent.submit(input.closest("form")!);
    });
  await send("/저장로그");
  expect(spy).toHaveBeenCalledWith({ type: "command", command: "/저장로그" });
  await waitFor(() => expect(screen.getByText("[저장한 로그]")).toBeTruthy());
  // 두 번째부터 서버는 아무것도 보내지 않는다. 받은 줄을 다시 보인다
  await send("/저장로그");
  await waitFor(() => expect(screen.getAllByText("[저장한 로그]")).toHaveLength(2));
  cleanup();
  // 다른 세션은 받은 줄이 없으니 없다고 알린다
  const other = new MockApiClient({ delayMs: 0, random: () => 0 });
  vi.spyOn(other, "action").mockResolvedValue({ accepted: true, events: [] });
  render(
    <GameProvider api={other} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <ChatRoom />
    </GameProvider>,
  );
  const input2 = screen.getByLabelText("입력");
  await act(async () => {
    fireEvent.change(input2, { target: { value: "/저장로그" } });
    fireEvent.submit(input2.closest("form")!);
  });
  await waitFor(() => expect(screen.getByText(NOTHING_SAVED)).toBeTruthy());
});

it("하다 만 귓속말과 모르는 명령은 대화로 새지 않는다", async () => {
  const { isWhisperTry, parseWhisper, UNKNOWN_COMMAND } = await import("../text/chatRoom");
  for (const t of ["/w", "/귓", "/귓 별사탕", "/ㅈ 별사탕"]) expect(isWhisperTry(t)).toBe(true);
  for (const t of ["/www", "/귓밥", "귓"]) expect(isWhisperTry(t)).toBe(false);
  expect(parseWhisper("/ㅈ 별사탕 안녕")).toEqual({ to: "별사탕", text: "안녕" });
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const sent = vi.spyOn(api, "sendMessage");
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <ChatRoom />
    </GameProvider>,
  );
  const input = screen.getByLabelText("입력");
  for (const value of ["/귓 별사탕", "/없는거"]) {
    await act(async () => {
      fireEvent.change(input, { target: { value } });
      fireEvent.submit(input.closest("form")!);
    });
  }
  expect(sent).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain(UNKNOWN_COMMAND);
});

it("도움말은 다음 줄을 치면 걷힌다 (새 대화가 도움말 위로 밀려 가려지지 않게)", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <ChatRoom />
    </GameProvider>,
  );
  const input = await screen.findByLabelText("입력");
  const send = (v: string) =>
    act(async () => {
      fireEvent.change(input, { target: { value: v } });
      fireEvent.submit(input.closest("form")!);
    });
  await send("/?");
  expect(screen.getByRole("note").textContent).toContain("대화방 명령어");
  await send("/w");
  expect(screen.queryByRole("note")).toBeNull();
});
