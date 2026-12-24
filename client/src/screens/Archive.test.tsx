import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SessionState } from "../api/types";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { resetDownloads } from "../game/downloads";
import * as sound from "../fx/sound";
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
  await screen.findByText(/런던\.wav/);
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
      const unlocked_areas = ["wav_london", ...unlocked];
      (api as unknown as { state: SessionState }).state.unlocked_areas = unlocked_areas;
      return { ...res, state: { ...res.state, unlocked_areas } };
    });
    render(<GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}><Archive /></GameProvider>);
    return async (t: string) => {
      const input = await screen.findByLabelText("입력");
      await screen.findAllByText(/런던\.wav|사진\.jpg/);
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

  it("2막 4컷만 열렸으면 그 사진, 아직 올리지 않았으면 목록에 없다", async () => {
    const type = setup(["photo_a2"]);
    await type("2");
    await type("2");
    await waitFor(() => expect(img()?.getAttribute("src")).toBe("/assets/photos/photo_a2.png"));
    cleanup();
    setup([]);
    await screen.findByText(/런던\.wav/);
    expect(document.body.textContent).not.toContain("사진.jpg");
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

it("올리지 않은 파일은 보이지 않고, 글 파일은 처음부터 읽을 수 있다 (서버에 묻지 않는다)", async () => {
  expect(visibleFiles(1, [])).toEqual([]);
  expect(visibleFiles(2, ["wav_london"]).map((f) => f.id)).toEqual(["wav_london"]);
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    return { ...res, state: { ...res.state, unlocked_areas: [] } };
  });
  const sent = vi.spyOn(api, "action");
  render(<GameProvider api={api}><Archive /></GameProvider>);
  fireEvent.click(await screen.findByText(/컵라면_비교\.txt/));
  expect(screen.getByRole("document").textContent).toContain("물이 미지근하오");
  expect(sent).not.toHaveBeenCalled();
});

it("동생방.avi를 재생하면 서버가 정한 길이로 영상이 돈다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    (api as unknown as { state: SessionState }).state.unlocked_areas = ["homepage_galaxy"];
    return { ...res, state: { ...res.state, unlocked_areas: ["homepage_galaxy"] } };
  });
  const real = api.action.bind(api);
  vi.spyOn(api, "action").mockImplementation(async (a) =>
    a.type === "media" && a.action === "play_video"
      ? { accepted: true, events: [{ type: "event", event_id: "ev_room_video_1", step: "room_vhs_play", duration_sec: 40, camera: "center", door_light: false }] }
      : real(a),
  );
  render(<GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}><Archive /></GameProvider>);
  await screen.findByText(/1\. 동생방\.avi/);
  const type = async (t: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: t } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  await type("1");
  expect(document.querySelector(".vhs-frame")).toBeNull();
  await type("2");
  expect(document.querySelector(".vhs-osd")?.textContent).toBe("▶ PLAY 0:00:00");
  await type("0");
  expect(document.querySelector(".vhs-frame")).toBeNull();
});

it("222.MOD 미리듣기는 누를 때마다 들린다. 서버가 틀어 주면 겹쳐 틀지 않는다", async () => {
  const cue = vi.spyOn(sound, "playModCue").mockImplementation(() => undefined);
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    return { ...res, state: { ...res.state, act: 3, unlocked_areas: [] } };
  });
  const sent = vi.spyOn(api, "action").mockResolvedValue({ accepted: true, events: [{ type: "event", event_id: "ev_mod_preview", step: "play_audio", asset: "mod222_preview", sec: 30 }] });
  vi.spyOn(api, "getState").mockImplementation(async () => ({ ...(await create({ difficulty: "normal", record_input: true })).state, act: 3, unlocked_areas: [] }));
  render(<GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}><Archive /></GameProvider>);
  fireEvent.click(await screen.findByText(/222\.MOD/));
  fireEvent.click(await screen.findByText("1. 미리듣기"));
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  await act(async () => {});
  expect(cue).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toContain("▶ 222.MOD  00:00 / 00:30");
  sent.mockResolvedValue({ accepted: true, events: [] });
  fireEvent.click(await screen.findByText("1. 미리듣기"));
  await waitFor(() => expect(cue).toHaveBeenCalledWith({ sec: sound.MOD_PREVIEW_SEC }));
});

it("파일을 보는 사이에 다른 파일이 올라와도 보던 파일이 그대로다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    return { ...res, state: { ...res.state, act: 3, connected: true, unlocked_areas: ["homepage_galaxy"] } };
  });
  let post!: () => void;
  const posted = new Promise<void>((ok) => (post = ok));
  vi.spyOn(api, "events").mockImplementation(async function* () {
    await posted;
    yield { type: "state_patch", patch: { unlocked_areas: ["homepage_galaxy", "wav_london"] } } as never;
    await new Promise(() => undefined);
  });
  render(<GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}><Archive /></GameProvider>);
  const type = async (v: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: v } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  await screen.findByText(/1\. 동생방\.avi/);
  await type("1");
  await act(async () => post());
  expect(screen.getByText("동생방.avi")).toBeTruthy();
  await type("0");
  await screen.findByText(/1\. 런던\.wav/);
});

it("글 파일을 읽는 중에 서버 로그 번호를 쳐도 읽던 글이 그대로다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    return { ...res, state: { ...res.state, act: 3, unlocked_areas: [] } }; // 1. 222.MOD  2. 서버 로그
  });
  render(<GameProvider api={api}><Archive /></GameProvider>);
  fireEvent.click(await screen.findByText(/컵라면_비교\.txt/));
  const input = screen.getByLabelText("입력");
  await act(async () => {
    fireEvent.change(input, { target: { value: "2" } });
    fireEvent.submit(input.closest("form")!);
  });
  expect(screen.getByRole("document")).toBeTruthy();
  expect(document.body.textContent).toContain("없는 번호입니다.");
});
