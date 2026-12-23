import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { zoomAt } from "../fx/RoomScene";
import { CASSETTE_IMG, LIGHT_LAST_SEC, parseVhsInput, RoomVhs, tapeCounter, tapeLines, VHS_TARGET } from "./RoomVhs";

afterEach(cleanup);

it("입력 번호를 MediaAction으로 바꾼다", () => {
  expect(parseVhsInput("2")).toEqual({ type: "media", action: "reverse_play", target: VHS_TARGET });
  expect(parseVhsInput("9")).toBeNull();
});

it("화면에 안내가 나온다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(
    <GameProvider api={api}>
      <RoomVhs />
    </GameProvider>,
  );
  await act(async () => {
    fireEvent.submit(screen.getByLabelText("입력").closest("form")!);
  });
  expect(document.body.textContent).toContain("1 재생");
});

it("잡음 글자 대신 vhs/ 이미지 틀을 쓰고, 거꾸로 틀면 트래킹 화면과 REV 표시로 바뀐다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(
    <GameProvider api={api}>
      <RoomVhs />
    </GameProvider>,
  );
  expect(document.body.textContent).not.toContain("▒");
  const img = () => document.querySelector(".vhs-frame img")!.getAttribute("src");
  expect(img()).toBe("/assets/vhs/crt_blank.png");
  expect(document.querySelector(".vhs-frame .vhs")).not.toBeNull();
  const input = screen.getByLabelText("입력");
  await act(async () => {
    fireEvent.change(input, { target: { value: "2" } });
    fireEvent.submit(input.closest("form")!);
  });
  expect(img()).toBe("/assets/vhs/tracking_error.png");
  expect(document.querySelector(".vhs-osd")!.textContent).toBe("◀ REV");
});

describe("동생 방 영상 길이·카메라 (서버 room_vhs_play)", () => {
  afterEach(() => vi.useRealTimers());

  it("데크 카운터 모양", () => {
    expect(tapeCounter(0)).toBe("0:00:00");
    expect(tapeCounter(70)).toBe("0:01:10");
  });

  it("카메라는 문 쪽으로만 다가가고, 같은 위치면 배율이 고정이다", () => {
    expect(zoomAt("center", 0)).toBe(1);
    expect(zoomAt("center", 1)).toBe(1);
    expect(zoomAt("toward_door", 0)).toBeLessThan(zoomAt("toward_door", 1));
    expect(zoomAt("at_door", 0)).toBeGreaterThanOrEqual(zoomAt("toward_door", 1));
    expect(zoomAt("at_door", 2)).toBe(zoomAt("at_door", 1));
  });

  it("볼 때마다 서버가 준 길이만큼 돌고, 세 번째엔 마지막에만 문틈 빛이 든다", async () => {
    vi.useFakeTimers();
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    await api.createSession({ difficulty: "normal", record_input: true });
    render(
      <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
        <RoomVhs />
      </GameProvider>,
    );
    const osd = () => document.querySelector(".vhs-osd")!.textContent;
    const play = async () => {
      const input = screen.getByLabelText("입력");
      await act(async () => {
        fireEvent.change(input, { target: { value: "1" } });
        fireEvent.submit(input.closest("form")!);
      });
    };
    const run = async (sec: number) => {
      await act(async () => {
        vi.advanceTimersByTime(sec * 1000);
      });
    };
    for (const len of [40, 55]) {
      await play();
      expect(osd()).toBe("▶ PLAY 0:00:00");
      expect(document.querySelector(".room-scene")).not.toBeNull();
      await run(len + 5);
      expect(osd()).toBe(`■ STOP ${tapeCounter(len)}`);
      expect(document.querySelector("[data-door=light]")).toBeNull();
    }
    await play();
    await run(70 - LIGHT_LAST_SEC - 1);
    expect(document.querySelector("[data-door=light]")).toBeNull();
    await run(LIGHT_LAST_SEC + 1);
    expect(osd()).toBe("■ STOP 0:01:10");
    expect(document.querySelector("[data-door=light]")).not.toBeNull();
  });
});

it("방 구석 카세트: 평소엔 라벨이 뭉개져 있고, room_vhs_focus가 오면 잠깐 '쌤 곡'이 읽힌다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    return { ...res, state: { ...res.state, connected: true } };
  });
  vi.spyOn(api, "events").mockImplementation(async function* () {
    yield { type: "event", event_id: "ev_mod_preview", step: "room_vhs_focus", target: "cassette_label" } as never;
  });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <RoomVhs />
    </GameProvider>,
  );
  const box = screen.getByLabelText("카세트");
  expect(box.querySelector("img")?.getAttribute("src")).toBe(CASSETTE_IMG);
  const sharp = await screen.findByAltText("쌤 곡");
  expect(sharp.getAttribute("src")).toBe("/assets/props/cassette_focus.png");
  fireEvent.error(box.querySelector("img")!);
  expect(box.textContent).toContain("[▭ ");
});

it("접속이 끊긴 방에는 대화방의 입장·퇴장 줄이 나오지 않는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const created = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (r) => {
    const s = await created(r);
    return { ...s, state: { ...s.state, connected: true, screen: "room_vhs" } };
  });
  vi.spyOn(api, "events").mockImplementation(async function* () {
    yield { type: "system", text: "접속을 종료합니다." };
    yield { type: "npc_leave", handle: "새벽세시" };
  } as never);
  render(
    <GameProvider api={api}>
      <RoomVhs />
    </GameProvider>,
  );
  expect(await screen.findByText("접속을 종료합니다.")).toBeTruthy();
  expect(document.body.textContent).not.toContain("퇴장");
});

it("영상 아래에는 접속을 끊은 뒤의 줄만 남는다", () => {
  const sys = (text: string) => ({ kind: "system", text }) as const;
  const npc = { kind: "npc", id: "1", handle: "0000", text: "백업 복구 오류임", done: true } as const;
  const aside = { kind: "aside", text: "내 문장이다." } as const;
  expect(tapeLines([sys("앞줄"), npc, sys("접속을 종료합니다."), npc, aside])).toEqual([sys("접속을 종료합니다."), aside]);
  expect(tapeLines([npc, sys("뒤집힌 소리")])).toEqual([sys("뒤집힌 소리")]);
});
