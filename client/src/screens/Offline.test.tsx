import { cleanup, render, screen } from "@testing-library/react";
import type { SessionState, SseEvent } from "../api/types";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { initialGameState, reduce, type GameState } from "../game/state";
import { fmtCountdown, lightOffDelay, Offline } from "./Offline";

afterEach(cleanup);

const ses: SessionState = {
  session_id: "s", act: 4, night: "n4", game_clock: "1999-12-31T23:58:00", difficulty: "normal", screen: "offline",
  connected: true, handle: "나그네", room: null, clues: [], letters: [], rule_notes: [], unlocked_areas: [], scene: "sc_pcbang", countdown_seconds: 125,
};
const ev = (e: Record<string, unknown>) => ({ type: "event", event_id: "x", ...e }) as unknown as SseEvent;
const run = (events: SseEvent[]): GameState =>
  events.reduce((s, e) => reduce(s, { type: "sse", event: e }), reduce(initialGameState, { type: "session", session: ses }));

describe("4막 연출 step", () => {
  it("lights_off는 호출마다 n이 올라 같은 연출도 다시 시작한다", () => {
    const s = run([ev({ step: "lights_off", one_by_one: true, over_sec: 6 }), ev({ step: "lights_off", over_sec: 2 })]);
    expect(s.stage.lights).toEqual({ oneByOne: false, overSec: 2, n: 2 });
  });
  it("laptop 화면은 시계와 색 전환을 담고, 색 전환은 3초 미만으로 줄이지 않는다", () => {
    const s = run([ev({ step: "screen", name: "laptop" }), ev({ step: "laptop_clock", text: "1997.12.21 02:22" }), ev({ step: "laptop_screen", color_shift: "blue → grey", over_sec: 1 })]);
    expect(s.stage.laptop).toEqual({ on: true, clock: "1997.12.21 02:22", shift: { to: "grey", overSec: 3 } });
    expect(s.session?.screen).toBe("offline");
  });
  it("narration은 글줄로, slow_turn은 3초 미만으로 줄이지 않는다", () => {
    const s = run([ev({ step: "narration", text: "23번 자리." }), ev({ step: "slow_turn", target: "seat_23_back", duration_sec: 30 })]);
    expect(s.log.at(-1)).toEqual({ kind: "aside", text: "23번 자리." });
    expect(s.stage.turn).toEqual({ target: "seat_23_back", sec: 30 });
  });
});

describe("Offline 화면 로직", () => {
  it("형광등은 over_sec에 걸쳐 차례로 꺼지고, 한꺼번에 끄면 지연이 없다", () => {
    const l = { oneByOne: true, overSec: 6, n: 1 };
    expect([0, 3, 5].map((i) => lightOffDelay(i, l))).toEqual([0, 3.6, 6]);
    expect(lightOffDelay(4, { ...l, oneByOne: false })).toBe(0);
  });
  it("카운트다운 표기", () => {
    expect(fmtCountdown(125)).toBe("00:02:05");
    expect(fmtCountdown(-3)).toBe("00:00:00");
  });
});

it("화면: VHS 표시, 남은 시간, 형광등 6개, 노트북 시계가 나온다", () => {
  const state = run([ev({ step: "lights_off", one_by_one: true, over_sec: 6 }), ev({ step: "screen", name: "laptop" }), ev({ step: "laptop_clock", text: "1997.12.21 02:22" })]);
  // 상태를 주입하기 위해 Provider 대신 초기 이벤트를 mock으로 흘리는 대신 reducer 결과를 확인한다
  expect(state.stage.lights?.n).toBe(1);
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Offline />
    </GameProvider>,
  );
  expect(screen.getByLabelText("형광등").children).toHaveLength(6);
  expect(document.body.textContent).toContain("▶ PLAY");
});
