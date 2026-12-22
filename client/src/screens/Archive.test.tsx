import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SessionState } from "../api/types";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { resetDownloads } from "../game/downloads";
import { Archive, FILES, toMedia, visibleFiles } from "./Archive";

afterEach(cleanup);

it("파일 번호와 명령을 MediaAction으로 바꾼다", () => {
  const files = visibleFiles(2);
  expect(toMedia(files, "1", "3")).toEqual({ type: "media", action: "reverse_play", target: "wav_london" });
  expect(toMedia(files, "2", "2")).toEqual({ type: "media", action: "zoom", target: "photo_a3" });
  expect(toMedia(files, "3", "2")).toEqual({ type: "media", action: "play_video", target: "vhs_room" });
  expect(toMedia(files, "3", "3")).toBeNull();
  expect(toMedia(files, "9", "1")).toBeNull();
});

it("사진 뒤쪽 확대는 region background를 보낸다 (act3 ev_photo_my_room)", () => {
  expect(toMedia(visibleFiles(3), "2", "3")).toEqual({ type: "media", action: "zoom", target: "photo_a3", region: "background" });
});

it("222.MOD는 3막부터 보이고 미리듣기만 된다 (act3 ev_mod_preview)", () => {
  expect(visibleFiles(2).map((f) => f.id)).not.toContain("mod222");
  const files = visibleFiles(3);
  expect(files.map((f) => f.id)).toContain("mod222");
  const no = String(files.findIndex((f) => f.id === "mod222") + 1);
  expect(toMedia(files, no, "1")).toEqual({ type: "media", action: "preview", target: "mod222" });
  expect(toMedia(files, no, "2")).toBeNull();
});

it("파일 대상 id는 content/acts의 player_action target과 같다", () => {
  expect(FILES.map((f) => f.id).sort()).toEqual(["mod222", "photo_a3", "vhs_room", "wav_london"]);
});

it("파일을 고르면 명령 목록이 나온다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(<GameProvider api={api}><Archive /></GameProvider>);
  await act(async () => {
    const input = screen.getByLabelText("입력");
    fireEvent.change(input, { target: { value: "1" } });
    fireEvent.submit(input.closest("form")!);
  });
  expect(document.body.textContent).toContain("3번 : 거꾸로");
});

describe("사진.jpg 보기·확대", () => {
  const setup = (unlocked: string[]) => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const create = api.createSession.bind(api);
    vi.spyOn(api, "createSession").mockImplementation(async (req) => {
      const res = await create(req);
      (api as unknown as { state: SessionState }).state.unlocked_areas.push(...unlocked);
      return { ...res, state: { ...res.state, unlocked_areas: [...res.state.unlocked_areas, ...unlocked] } };
    });
    render(<GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}><Archive /></GameProvider>);
    return async (t: string) => {
      const input = await screen.findByLabelText("입력");
      await act(async () => {
        fireEvent.change(input, { target: { value: t } });
        fireEvent.submit(input.closest("form")!);
      });
    };
  };
  const img = () => document.querySelector<HTMLImageElement>(".photo img");

  it("3막 사진이 열렸으면 보기는 전체, 뒤쪽 확대는 책상 쪽을 키운다", async () => {
    const type = setup(["photo_a2", "photo_a3"]);
    await type("2");
    await type("1");
    await waitFor(() => expect(img()?.getAttribute("src")).toBe("/assets/photos/photo_a3.png"));
    expect(img()!.style.width).toBe("320px");
    await type("3");
    await waitFor(() => expect(parseFloat(img()!.style.width)).toBeGreaterThan(700));
    expect(parseFloat(img()!.style.left)).toBeLessThan(0);
    await type("0");
    expect(img()).toBeNull();
  });

  it("2막 4컷만 열렸으면 그 사진, 아무것도 안 열렸으면 그림 없음", async () => {
    const type = setup(["photo_a2"]);
    await type("2");
    await type("2");
    await waitFor(() => expect(img()?.getAttribute("src")).toBe("/assets/photos/photo_a2.png"));
    cleanup();
    const type2 = setup([]);
    await type2("2");
    await type2("1");
    expect(img()).toBeNull();
  });
});

describe("다운로드 걸어두기", () => {
  afterEach(() => {
    vi.useRealTimers();
    resetDownloads();
  });

  it("고르면 진행 막대가 나오고, 나갔다 와도 목록에 받는 중으로 남는다. 222.MOD는 98%에서 NO CARRIER", async () => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const create = api.createSession.bind(api);
    vi.spyOn(api, "createSession").mockImplementation(async (req) => {
      const res = await create(req);
      return { ...res, state: { ...res.state, act: 3 } };
    });
    const sent = vi.spyOn(api, "action");
    render(<GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}><Archive /></GameProvider>);
    const type = async (t: string) => {
      const input = await screen.findByLabelText("입력");
      await act(async () => {
        fireEvent.change(input, { target: { value: t } });
        fireEvent.submit(input.closest("form")!);
      });
    };
    await screen.findByText(/4\. 222\.MOD/);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    await type("3"); // 동생방.avi
    await type("3"); // 다운로드
    expect(document.body.textContent).toContain("ZMODEM 받는 중 : 동생방.avi");
    expect(document.body.textContent).toMatch(/남은 시간 1\d:\d\d/);
    await type("0");
    expect(document.body.textContent).toMatch(/3\. 동생방\.avi \(받는 중 \d+%\)/);
    await type("4"); // 222.MOD
    await type("2");
    await act(async () => void vi.advanceTimersByTime(120_000));
    expect(document.body.textContent).toContain("NO CARRIER");
    expect(document.body.textContent).toContain(" 98%");
    expect(sent.mock.calls.some(([a]) => a.type === "media" && a.target === "mod222" && a.action !== "preview")).toBe(false);
  });
});

describe("파일 화면에 보이는 줄", () => {
  it("동작 결과(시스템·끼워 넣은 글·독백)만, 입장·퇴장 줄과 방 대사는 뺀다", async () => {
    const { isFileLine } = await import("./Archive");
    expect(isFileLine({ kind: "insert", text: "[저장한 로그]" })).toBe(true);
    expect(isFileLine({ kind: "aside", text: "알아들을 수 없다." })).toBe(true);
    expect(isFileLine({ kind: "system", text: "*** 은하수 님이 입장하셨습니다 ***" })).toBe(false);
    expect(isFileLine({ kind: "system", text: "*** 0000님이 퇴장하셨습니다 ***" })).toBe(false);
    expect(isFileLine({ kind: "npc", id: "m", handle: "은하수", text: "응", done: true } as never)).toBe(false);
  });
});
