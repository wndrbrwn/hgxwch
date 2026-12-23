import { ApiError } from "../api/client";
// mock 서버로 화면 전환이 동작하는지 (클라이언트 뼈대 완료 기준).
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { SCREENS } from "../api/types";
import { App } from "../App";
import { ROOM_HINT } from "../text/chatRoom";
import { SCREEN_VIEWS } from "./ScreenRouter";

afterEach(cleanup);

function setup() {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const utils = render(<App api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }} />);
  const current = () => utils.container.querySelector("[data-screen]")?.getAttribute("data-screen");
  const type = async (text: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: text } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  return { api, current, type, ...utils };
}

async function toChatRoom(s: ReturnType<typeof setup>) {
  await waitFor(() => expect(s.current()).toBe("member_check"));
  await s.type("홍길동");
  await s.type("나그네");
  await waitFor(() => expect(s.current()).toBe("main_menu"));
  await s.type("1");
  await waitFor(() => expect(s.current()).toBe("club"));
  await s.type("3");
  await waitFor(() => expect(s.current()).toBe("chat_room"));
}

describe("화면 전환 (mock)", () => {
  it("회원정보 재확인 → 모뎀 → 메인 메뉴 → 동호회 → 대화방", async () => {
    const s = setup();
    await toChatRoom(s);
    expect(screen.getByText("*** 나그네님이 입장하셨습니다 ***")).toBeTruthy();
    expect(screen.getByText(/새벽 수다방 \(3명\)/)).toBeTruthy();
  });

  it("대화방에서 말하면 스트리밍 답이 한 줄로 찍힌다", async () => {
    const s = setup();
    await toChatRoom(s);
    await s.type("하이루");
    expect(screen.getByText("[나그네] 하이루")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("log").textContent).toContain("[0000] 공지 정리 중임. 나중에."));
  });

  it("/w 대화명 말은 귓속말로 보내고, 그 사람의 귓속말 답이 따로 찍힌다", async () => {
    const s = setup();
    await toChatRoom(s);
    const sent = vi.spyOn(s.api, "sendMessage");
    await s.type("/w 별사탕 안녕하세요");
    expect(screen.getByText("[별사탕님께 귓속말] 안녕하세요")).toBeTruthy();
    expect(sent.mock.calls[0]![0]).toMatchObject({ channel: "whisper", to: "별사탕", text: "안녕하세요" });
    await waitFor(() => expect(screen.getByText(/^\[별사탕님의 귓속말\] /)).toBeTruthy());
    // 대화명만 치면 쓰는 법을 알려 주고 보내지 않는다
    await s.type("/w 별사탕");
    expect(screen.getByText("귓속말 : /w 대화명 할 말")).toBeTruthy();
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it("메뉴 줄과 대화방 명령을 눌러서도 오간다 (입력창 포커스는 그대로)", async () => {
    const s = setup();
    await waitFor(() => expect(s.current()).toBe("member_check"));
    await s.type("홍길동");
    await s.type("나그네");
    await waitFor(() => expect(s.current()).toBe("main_menu"));
    const click = async (input: string) => {
      const el = document.querySelector(`[data-input="${input}"]`)!;
      expect(fireEvent.mouseDown(el)).toBe(false); // 기본 동작(포커스 이동)을 막는다
      await act(async () => {
        fireEvent.click(el);
      });
    };
    await click("1");
    await waitFor(() => expect(s.current()).toBe("club"));
    await click("3");
    await waitFor(() => expect(s.current()).toBe("chat_room"));
    await click("/편지");
    await waitFor(() => expect(s.current()).toBe("letter"));
    await click("0");
    await waitFor(() => expect(s.current()).toBe("chat_room"));
    await click("/q");
    await waitFor(() => expect(s.current()).toBe("club"));
  });

  it("명령어와 번호로 오가며, 없는 번호는 무시한다", async () => {
    const s = setup();
    await toChatRoom(s);
    await s.type("/편지");
    await waitFor(() => expect(s.current()).toBe("letter"));
    await s.type("0");
    await waitFor(() => expect(s.current()).toBe("chat_room"));
    await s.type("/나가기");
    await waitFor(() => expect(s.current()).toBe("club"));
    await s.type("9");
    expect(s.current()).toBe("club");
    await s.type("1");
    await waitFor(() => expect(s.current()).toBe("bbs"));
    await s.type("/나가기");
    await waitFor(() => expect(s.current()).toBe("club"));
    await s.type("0");
    await waitFor(() => expect(s.current()).toBe("main_menu"));
  });

  it("대화방에서 /?는 명령어 목록을 보이고 서버로 보내지 않으며, /q로 나간다", async () => {
    const s = setup();
    await toChatRoom(s);
    expect(document.body.textContent).toContain(ROOM_HINT);
    await s.type("/?");
    expect(screen.getByRole("note").textContent).toContain("/나가기, /q");
    expect(screen.queryByText("[나그네] /?")).toBeNull();
    await s.type("/Q");
    await waitFor(() => expect(s.current()).toBe("club"));
  });

  it("세션 시작에 실패하면 전화를 다시 거는 화면이 남는다", async () => {
    const api = new MockApiClient({ delayMs: 0 });
    api.createSession = () => Promise.reject(new Error("down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<App api={api} />);
    await waitFor(() => expect(screen.getByText(/접속 중입니다/)).toBeTruthy(), { timeout: 4000 });
    err.mockRestore();
  });

  it("배포 설정이 빠졌으면 다시 걸지 않고 접속할 수 없다고 알린다", async () => {
    const api = new MockApiClient({ delayMs: 0 });
    const create = vi.spyOn(api, "createSession").mockRejectedValue(new ApiError(503, { code: "edge_not_configured", message: "" }));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<App api={api} />);
    await screen.findByText(/지금은 접속할 수 없습니다/);
    expect(create).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });

  it("명세의 모든 화면에 뷰가 있다", () => {
    for (const sc of SCREENS) expect(typeof SCREEN_VIEWS[sc]).toBe("function");
  });
});
