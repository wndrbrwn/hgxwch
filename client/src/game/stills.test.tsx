import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { SessionState } from "../api/types";
import { initialGameState, reduce, type GameState } from "./state";
import { NIGHT_END_STILLS } from "../screens/Modem";
import { LAST_LOG_STILL, PHONE_STILL, RULE_NOTE_STILL, SCREEN_STILLS, SPEAKER_STILLS, TURN_STILL } from "./stills";

const offline = {
  session_id: "s",
  act: 4,
  night: "n5",
  game_clock: "1999-12-31T21:30:00",
  difficulty: "normal",
  screen: "offline",
  connected: true,
  handle: "나그네",
  room: null,
  clues: [],
  letters: [],
  rule_notes: [],
  unlocked_areas: [],
} as unknown as SessionState;

type Msg = Parameters<typeof reduce>[1];
const ev = (e: Record<string, unknown>) => ({ type: "sse", event: { type: "event", event_id: "ev", ...e } }) as unknown as Msg;
const npc = (handle: string, id: string) =>
  ({ type: "sse", event: { type: "npc_message", handle, message_id: id, chunk: "음", done: true, channel: "offline" } }) as unknown as Msg;
const start: GameState = reduce(initialGameState, { type: "session", session: offline });

describe("오프라인 정지 화면 고르기", () => {
  it("말한 사람 자리 그림으로 바꾸고, 같은 사람이 이어 말하면 다시 띄우지 않는다", () => {
    let s = reduce(start, npc("은하수", "m1"));
    expect(s.stage.still?.id).toBe("eunhasu_hands");
    const n = s.stage.still?.n;
    s = reduce(s, npc("은하수", "m2"));
    expect(s.stage.still?.n).toBe(n);
    s = reduce(s, ev({ step: "chat", npc: "britpop", handle: "브릿팝", line: "아." }));
    expect(s.stage.still?.id).toBe("britpop_back");
  });

  it("대화방(통신 화면)이나 모르는 대화명에는 그림을 바꾸지 않는다", () => {
    const room = reduce(initialGameState, { type: "session", session: { ...offline, screen: "chat_room" } });
    expect(reduce(room, npc("은하수", "m1")).stage.still).toBeNull();
    expect(reduce(start, npc("나그네2", "m1")).stage.still).toBeNull();
  });

  it("수첩이 떠 있으면 말한 사람 그림으로 덮지 않는다. 확대 대상은 기억한다", () => {
    let s = reduce(start, ev({ step: "vhs_still", still: "notebook_page" }));
    expect(s.stage.zoom).toBe("notebook_page");
    s = reduce(s, ev({ step: "npc_scripted", npc: "eunhasu", line: "…" }));
    s = reduce(s, npc("은하수", "m1"));
    expect(s.stage.still?.id).toBe("notebook_page");
    // 23번 자리는 덮는다. 확대 대상은 남는다
    s = reduce(s, ev({ step: "slow_turn", target: "seat_23_back", duration_sec: 30 }));
    expect(s.stage.still?.id).toBe(TURN_STILL);
    expect(s.stage.zoom).toBe("notebook_page");
    // 확대하려고 다시 펴면 수첩
    s = reduce(s, { type: "still_show", id: "notebook_page" });
    expect(s.stage.still?.id).toBe("notebook_page");
  });

  it("23번 자리·정전 뒤에는 말한 사람 그림으로 바꾸지 않는다", () => {
    let s = reduce(start, ev({ step: "slow_turn", target: "seat_23_back", duration_sec: 30 }));
    s = reduce(s, npc("0000", "m1"));
    expect(s.stage.still?.id).toBe(TURN_STILL);
    s = reduce(s, ev({ step: "screen", name: "laptop" }));
    expect(s.stage.still?.id).toBe("laptop_dark");
    s = reduce(s, npc("별사탕", "m2"));
    expect(s.stage.still?.id).toBe("laptop_dark");
  });

  it("0000이 노트북을 열면 트래커 화면 그림", () => {
    const s = reduce(start, ev({ step: "screen", name: "tracker_view" }));
    expect(s.stage.still?.id).toBe("tracker_laptop");
    expect(s.stage.laptop.on).toBe(true);
  });

  it("집을 나설 때는 현관 그림, 서버가 보낸 그림은 그다음에 덮는다", () => {
    let s = reduce(start, ev({ step: "screen", name: "transition_to_vhs" }));
    expect(s.stage.still?.id).toBe("home_hallway");
    s = reduce(s, ev({ step: "vhs_still", still: "pcbang_entrance" }));
    expect(s.stage.still?.id).toBe("pcbang_entrance");
  });

  it("23:50 보낸 인물이 붙은 줄은 노트북 대화방 그림, 정전 뒤에는 그대로", () => {
    let s = reduce(start, ev({ step: "vhs_still", still: "notebook_page" }));
    s = reduce(s, ev({ step: "screen_insert", text: "회사에서 잠깐 들어왔소." }));
    expect(s.stage.still?.id).toBe("notebook_page");
    s = reduce(s, ev({ step: "screen_insert", text: "한 줄", from_id: "x" }));
    expect(s.stage.still?.id).toBe(LAST_LOG_STILL);
    expect(s.stage.zoom).toBe("notebook_page");
    s = reduce(s, ev({ step: "lights_off", one_by_one: true, over_sec: 6 }));
    s = reduce(s, ev({ step: "screen", name: "laptop" }));
    s = reduce(s, ev({ step: "screen_insert", text: "한 줄", from_id: "x" }));
    expect(s.stage.still?.id).toBe("laptop_dark");
  });

  it("고르는 그림은 모두 3D 컷이거나 파일이 있다", async () => {
    const { SHOTS } = await import("../scenes/pcbang");
    const { NIGHT_ENDS } = await import("../scenes/nightEnd");
    const dir = resolve(__dirname, "../../public/assets/vhs/stills");
    for (const id of [...Object.values(SPEAKER_STILLS), ...Object.values(SCREEN_STILLS), ...Object.values(NIGHT_END_STILLS), TURN_STILL, PHONE_STILL, LAST_LOG_STILL, RULE_NOTE_STILL]) {
      expect(id in SHOTS || id in NIGHT_ENDS || existsSync(`${dir}/${id}.png`), id).toBe(true);
    }
  });
});

describe("정전과 정지 화면", () => {
  it("하나씩 꺼지면 등 수만큼 계단으로, 한꺼번에면 바로 어두워진다", async () => {
    const { stillDimStyle } = await import("../screens/Offline");
    expect(stillDimStyle(null)).toBeUndefined();
    expect(stillDimStyle({ oneByOne: true, overSec: 6, n: 1 })?.animation).toBe("of-still-dim 7.2s steps(6, start) forwards");
    expect(stillDimStyle({ oneByOne: false, overSec: 0, n: 1 })?.animation).toContain("steps(1)");
  });
});

describe("23번 자리 고개", () => {
  it("단계는 0에서 TURN_MAX까지만 간다 (끝까지 돌지 않는다)", async () => {
    const { turnAt, TURN_MAX, TURN_STEPS } = await import("../screens/Offline");
    expect(turnAt(0)).toBe(0);
    expect(turnAt(TURN_STEPS)).toBe(TURN_MAX);
    expect(turnAt(TURN_STEPS + 5)).toBe(TURN_MAX);
    expect(TURN_MAX).toBeLessThan(1);
  });

  it("고개 그림에는 귀와 뺨 선만 있다 (얼굴 부위를 그리지 않는다)", async () => {
    const { render } = await import("@testing-library/react");
    const { TurnHead } = await import("../screens/Offline");
    const { container } = render(<TurnHead p={0.7} />);
    expect(container.querySelectorAll("ellipse")).toHaveLength(1);
    expect(container.querySelectorAll("path")).toHaveLength(1);
    expect(container.querySelectorAll("circle")).toHaveLength(0);
  });
});
