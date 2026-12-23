import type { SessionState } from "../api/types";
import { applyPatch, forceClock, initialGameState, reduce, type GameState } from "./state";

const base: SessionState = {
  session_id: "s",
  act: 1,
  night: "n1",
  game_clock: "1999-12-27T23:00:00",
  difficulty: "normal",
  screen: "chat_room",
  connected: true,
  handle: "나그네",
  room: { room_id: "room3", members: ["나그네"], displayed_count: 1 },
  clues: [],
  letters: [],
  rule_notes: [], memo: [],
  unlocked_areas: [],
};

describe("applyPatch", () => {
  it("있는 필드만 바꾼다", () => {
    const s = applyPatch(base, { game_clock: "1999-12-28T00:00:00" });
    expect(s.game_clock).toBe("1999-12-28T00:00:00");
    expect(s.screen).toBe("chat_room");
    expect(s).not.toBe(base);
  });

  it("행동 응답처럼 모든 필드가 채워진 patch의 null은 비우지 않는다 (room만 바뀜)", () => {
    const patch = {
      act: null, night: null, scene: null, game_clock: null, countdown_seconds: null, handle: null, screen: null,
      connected: null, room: { room_id: "room3", members: ["나그네★"], displayed_count: 1 },
      letters: null, rule_notes: null, unlocked_areas: null, ending: null,
    };
    const s = applyPatch({ ...base, scene: "sc_home", countdown_seconds: 10 }, patch);
    expect(s.handle).toBe("나그네");
    expect(s.scene).toBe("sc_home");
    expect(s.countdown_seconds).toBe(10);
    expect(s.room?.members).toEqual(["나그네★"]);
  });

  it("nullable 필드의 null은 비우고, 그 외 null은 무시한다", () => {
    const s = applyPatch(base, { room: null, handle: null });
    expect(s.room).toBeNull();
    expect(s.handle).toBeNull();
    const t = applyPatch(base, { screen: null, act: null });
    expect(t.screen).toBe("chat_room");
    expect(t.act).toBe(1);
  });
});

describe("reduce", () => {
  const withSession: GameState = reduce(initialGameState, { type: "session", session: base });

  it("방 영상에서 테이프를 튼 뒤 다시 읽은 상태가 서버 화면(대화방)이어도 방 영상에 남는다", () => {
    const vhs = reduce(withSession, { type: "sse", event: { type: "event", event_id: "ev", step: "screen", name: "room_vhs" } as never });
    expect(vhs.session?.screen).toBe("room_vhs");
    const kept = reduce(vhs, { type: "session", session: { ...base, game_clock: "1999-12-29T04:00:00" }, keepScreen: true });
    expect(kept.session?.screen).toBe("room_vhs");
    expect(kept.session?.game_clock).toBe("1999-12-29T04:00:00");
    // 이동은 서버 화면을 따른다
    expect(reduce(vhs, { type: "session", session: base }).session?.screen).toBe("chat_room");
  });

  it("연출 화면이 아니면 다시 읽은 상태의 화면을 따른다", () => {
    const s = reduce(withSession, { type: "session", session: { ...base, screen: "main_menu" }, keepScreen: true });
    expect(s.session?.screen).toBe("main_menu");
  });

  it("npc_message 조각을 message_id로 이어 붙인다", () => {
    let s = reduce(withSession, { type: "sse", event: { type: "npc_typing", handle: "0000", typing: true } });
    expect(s.typing).toEqual(["0000"]);
    for (const [chunk, done] of [["공지 ", false], ["정리", true]] as const) {
      s = reduce(s, {
        type: "sse",
        event: { type: "npc_message", handle: "0000", channel: "room", message_id: "m1", chunk, done },
      });
    }
    expect(s.log).toEqual([{ kind: "npc", id: "m1", handle: "0000", text: "공지 정리", done: true, stamp: null }]);
    expect(s.typing).toEqual([]);
  });

  it("내 메시지는 내 대화명으로 남는다", () => {
    const s = reduce(withSession, { type: "me", text: "하이루" });
    expect(s.log).toEqual([{ kind: "me", handle: "나그네", text: "하이루" }]);
  });

  it("대화방을 나가면 대화 줄을 비운다", () => {
    let s = reduce(withSession, { type: "sse", event: { type: "system", text: "x" } });
    s = reduce(s, { type: "sse", event: { type: "state_patch", patch: { screen: "club" } } });
    expect(s.session?.screen).toBe("club");
    expect(s.log).toEqual([]);
    expect(s.session?.room).toBeNull();
  });

  it("모뎀 화면(지난 밤 독백)을 지나 메인 메뉴로 가면 독백 줄을 비운다", () => {
    let s = reduce(withSession, { type: "sse", event: { type: "state_patch", patch: { screen: "modem" } } });
    s = reduce(s, { type: "sse", event: { type: "event", event_id: "e", step: "monologue", lines: ["행운의 편지라니."] } as never });
    expect(s.log.length).toBeGreaterThan(0);
    s = reduce(s, { type: "sse", event: { type: "state_patch", patch: { screen: "main_menu" } } });
    expect(s.log).toEqual([]);
  });

  it("편지함·규칙 노트에 갔다 와도 대화 줄은 남고, 그동안 인원 표시는 비운다", () => {
    let s = reduce(withSession, { type: "sse", event: { type: "system", text: "x" } });
    for (const screen of ["letter", "rule_note"] as const) {
      s = reduce(s, { type: "sse", event: { type: "state_patch", patch: { screen } } });
      expect(s.session?.room).toBeNull();
      s = reduce(s, { type: "sse", event: { type: "state_patch", patch: { screen: "chat_room", room: base.room } } });
      expect(s.session?.room?.displayed_count).toBe(1);
    }
    expect(s.log).toEqual([{ kind: "system", text: "x" }]);
  });

  it("세션 전 state_patch는 무시한다", () => {
    const s = reduce(initialGameState, { type: "sse", event: { type: "state_patch", patch: { screen: "club" } } });
    expect(s).toBe(initialGameState);
  });
});

describe("입퇴장", () => {
  it("입장·퇴장 문구를 시스템 줄로 찍고, 퇴장하면 입력 중 표시를 지운다", () => {
    let s: GameState = { ...initialGameState, typing: ["0000"] };
    s = reduce(s, { type: "sse", event: { type: "npc_join", handle: "비누" } });
    s = reduce(s, { type: "sse", event: { type: "npc_leave", handle: "0000" } });
    expect(s.log).toEqual([
      { kind: "system", text: "*** 비누님이 입장하셨습니다 ***" },
      { kind: "system", text: "*** 0000님이 퇴장하셨습니다 ***" },
    ]);
    expect(s.typing).toEqual([]);
  });
});

describe("story 이벤트", () => {
  const ev = (e: Record<string, unknown>) =>
    ({ type: "sse", event: { type: "event", event_id: "ev_x", ...e } }) as unknown as Parameters<typeof reduce>[1];
  const start: GameState = reduce(initialGameState, { type: "session", session: base });

  it("system_msg, monologue, offscreen_voice를 줄로 찍는다", () => {
    let s = reduce(start, ev({ step: "system_msg", text: "공지" }));
    s = reduce(s, ev({ step: "monologue", lines: ["삼수.", "은하수가 안 보인다."] }));
    s = reduce(s, ev({ step: "offscreen_voice", text: "밥 먹어라" }));
    expect(s.log.map((l) => l.kind)).toEqual(["system", "aside", "aside", "aside"]);
  });

  it("chat은 handle로 npc 줄을 만들고 입력 중 표시를 지운다", () => {
    let s = reduce(start, ev({ step: "typing", npc: "sysop", handle: "0000" }));
    expect(s.typing).toEqual(["0000"]);
    s = reduce(s, ev({ step: "chat", npc: "sysop", handle: "0000", line: "안녕", scripted: true }));
    expect(s.typing).toEqual([]);
    expect(s.log[0]).toMatchObject({ kind: "npc", handle: "0000", text: "안녕", done: true });
  });

  it("handle이 없으면 npc id를 내지 않고 건너뛴다", () => {
    const s = reduce(start, ev({ step: "chat", npc: "sysop", line: "안녕", scripted: true }));
    expect(s.log).toHaveLength(0);
  });

  it("echo_player는 내 줄로, 소리·효과 step은 무시한다", () => {
    let s = reduce(start, ev({ step: "echo_player", text: "저 여기 있어요" }));
    expect(s.log[0]).toMatchObject({ kind: "me", handle: "나그네" });
    s = reduce(s, ev({ step: "sfx", name: "door_knock_soft" }));
    expect(s.log).toHaveLength(1);
  });

  it("mirror_typing은 직전 화자를 따라 치고, 그 인물이 나가면 멈춘다", () => {
    let s = reduce(start, ev({ step: "mirror_typing", while: "player_typing" }));
    expect(s.mirror).toBeNull(); // 화자가 없으면 건너뛴다
    s = reduce(s, ev({ step: "chat", npc: "entity_222", handle: "은하수", line: "너 본명이 뭐야.", scripted: true }));
    s = reduce(s, ev({ step: "mirror_typing", while: "player_typing" }));
    expect(s.mirror).toBe("은하수");
    s = reduce(s, ev({ step: "system_msg", text: "*** 은하수 님이 퇴장하셨습니다 ***" }));
    expect(s.mirror).toBeNull();
  });

  it("sfx·clue는 상태에 쌓고, screen은 아는 이름만 화면을 바꾼다", () => {
    let s = reduce(start, ev({ step: "sfx", name: "door_knock_soft" }));
    expect(s.sfx).toEqual([{ name: "door_knock_soft" }]);
    s = reduce(s, ev({ step: "play_audio", asset: "london_reversed", quiet: true, sec: 4 }));
    s = reduce(s, ev({ step: "play_audio", asset: "room_tone", quiet: null, sec: null }));
    expect(s.sfx).toEqual([{ name: "door_knock_soft" }, { name: "london_reversed", sec: 4, quiet: true }, { name: "room_tone" }]);
    expect(s.log).toHaveLength(0); // 소리는 글줄을 남기지 않는다
    s = reduce(s, ev({ step: "clue", clue_id: "c_letter_v1" }));
    s = reduce(s, ev({ step: "clue", clue_id: "c_letter_v1" }));
    expect(s.clues).toEqual(["c_letter_v1"]);
    const before = s.session?.screen;
    s = reduce(s, ev({ step: "screen", name: "unknown_x" }));
    expect(s.session?.screen).toBe(before);
    s = reduce(s, ev({ step: "screen", name: "room_vhs" }));
    expect(s.session?.screen).toBe("room_vhs");
    s = reduce(s, ev({ step: "screen", name: "tracker_view" }));
    expect(s.session?.screen).toBe("offline");
    expect(s.stage.laptop.on).toBe(true); // 0000의 노트북 트래커
    s = reduce(s, ev({ step: "letter", version: "v1" }));
    s = reduce(s, ev({ step: "letter", version: "v1" }));
    expect(s.session?.letters.filter((v) => v === "v1")).toHaveLength(1);
  });

  it("fx_ramp는 3초 미만으로 올리지 않고, audio_duck은 release로 풀린다", () => {
    let s = reduce(start, ev({ step: "fx_ramp", to: "vhs_light", sec: 0 }));
    expect(s.fx).toEqual({ to: "vhs_light", sec: 3 });
    s = reduce(s, ev({ step: "audio_duck", layers: ["fluorescent"], sec: 0, hold: true }));
    expect(s.duck).toMatchObject({ layers: ["fluorescent"], hold: true });
    s = reduce(s, ev({ step: "audio_release", sec: 6 }));
    expect(s.duck).toBeNull();
  });
});

describe("sfx_clear", () => {
  it("효과음 큐를 비운다", () => {
    const s = { ...initialGameState, sfx: [{ name: "a" }] };
    expect(reduce(s, { type: "sfx_clear" }).sfx).toEqual([]);
  });
});

describe("night (다음 밤)", () => {
  it("지난 밤 대화·연출을 걷고 독백만 남기며, 얻은 단서는 지킨다", () => {
    const prev = { ...initialGameState, log: [{ kind: "system" as const, text: "x" }], clues: ["c1"], typing: ["별사탕"] };
    const session = { screen: "modem" } as unknown as Parameters<typeof reduce>[0]["session"] & object;
    const s = reduce(prev, { type: "night", session, monologue: ["하나", "둘"] });
    expect(s.log.map((l) => ("text" in l ? l.text : ""))).toEqual(["하나", "둘"]);
    expect(s.typing).toEqual([]);
    expect(s.clues).toEqual(["c1"]);
    expect(s.session).toBe(session);
  });
});

describe("2~4막 연출 step (쪽지·끼운 글·스틸·이름 목록·자동 입력·초점)", () => {
  const e = (step: Record<string, unknown>) =>
    ({ type: "sse", event: { type: "event", event_id: "ev", ...step } }) as unknown as Parameters<typeof reduce>[1];
  it("연출로 온 귓속말도 귓속말로 남는다", () => {
    const line = { step: "chat", npc: "chulgeun", handle: "출근중", line: "인사가 없구려.", scripted: true };
    expect(reduce(initialGameState, e({ ...line, channel: "whisper" })).log[0]).toMatchObject({ handle: "출근중", whisper: true });
    expect(reduce(initialGameState, e({ ...line, channel: "room" })).log[0]).not.toHaveProperty("whisper");
  });
  it("쪽지와 끼운 글은 줄로, 나머지는 무대 상태로 쌓고 n이 올라간다", () => {
    let s = reduce(initialGameState, e({ step: "note_from", npc: "byeolsatang", handle: "별사탕", text: "이거 또 왔어용ㅠ" }));
    s = reduce(s, e({ step: "text_insert", text: "4번. 남." }));
    expect(s.log).toEqual([
      { kind: "note", handle: "별사탕", text: "이거 또 왔어용ㅠ" },
      { kind: "insert", text: "4번. 남." },
    ]);
    s = reduce(s, e({ step: "vhs_still", still: "pcbang_entrance" }));
    s = reduce(s, e({ step: "vhs_still", still: "chulgeun_seat" }));
    expect(s.stage.still).toEqual({ id: "chulgeun_seat", n: 2, logAt: 2 });
    s = reduce(s, e({ step: "list_reveal", title: "SAMPLE NAMES", names: ["가", "나"] }));
    expect(s.stage.list).toEqual({ title: "SAMPLE NAMES", names: ["가", "나"], n: 1 });
    s = reduce(s, e({ step: "input_prefill", text: "지운 문장", typing: "slow" }));
    expect(s.stage.prefill).toEqual({ text: "지운 문장", slow: true, n: 1 });
    s = reduce(s, e({ step: "room_vhs_focus", target: "cassette_label" }));
    expect(s.stage.focus).toEqual({ target: "cassette_label", n: 1 });
  });

  it("쪽지 도착 알림은 쪽지함에 한 통으로 남고, 뒤따른 본문과 편지가 그 쪽지에 붙는다", () => {
    // 1막: HGXWCH 쪽지는 본문 없이 편지만
    let s = reduce(initialGameState, e({ step: "system_msg", text: "쪽지가 도착했습니다. (보낸 사람: HGXWCH)" }));
    s = reduce(s, e({ step: "letter", version: "v1" }));
    expect(s.notes).toEqual([expect.objectContaining({ handle: "HGXWCH", text: "", letter: "v1" })]);
    // 2막: 별사탕 쪽지는 본문 + 편지. 두 통이 되지 않는다
    s = reduce(s, e({ step: "system_msg", text: "쪽지가 도착했습니다. (보낸 사람: 별사탕)" }));
    s = reduce(s, e({ step: "note_from", npc: "byeolsatang", handle: "별사탕", text: "이거 또 왔어용ㅠ" }));
    s = reduce(s, e({ step: "letter", version: "v2" }));
    expect(s.notes).toHaveLength(2);
    expect(s.notes[1]).toEqual(expect.objectContaining({ handle: "별사탕", text: "이거 또 왔어용ㅠ", letter: "v2" }));
    // 4막: 보낸 사람이 빈 쪽지
    s = reduce(s, e({ step: "system_msg", text: "쪽지가 도착했습니다. (보낸 사람: )" }));
    s = reduce(s, e({ step: "letter", version: "v4" }));
    expect(s.notes[2]).toEqual(expect.objectContaining({ handle: "", letter: "v4" }));
    // 알림 없이 온 쪽지는 따로 한 통, 편지는 이미 붙은 쪽지에 다시 붙지 않는다
    s = reduce(s, e({ step: "note_from", npc: "britpop", handle: "브릿팝", text: "ㅋ" }));
    s = reduce(s, e({ step: "letter", version: "v9" }));
    expect(s.notes).toHaveLength(4);
    expect(s.notes[3]!.letter).toBeUndefined();
  });
});

describe("막 전환 테이프 라벨", () => {
  it("본 막은 다음 밤으로 넘어가도 기억한다 (같은 막에서는 다시 보이지 않는다)", () => {
    let s: GameState = reduce(initialGameState, { type: "session", session: base });
    expect(s.actSeen).toBeNull();
    s = reduce(s, { type: "act_seen", act: 1 });
    s = reduce(s, { type: "night", session: { ...base, act: 2 }, monologue: [] });
    expect(s.actSeen).toBe(1);
    expect(s.session?.act).toBe(2);
  });
});

describe("forceClock", () => {
  it("이른 시각으로 고정하면 다음 날로 넘긴다 (1999년 마지막 날 → 2000년)", () => {
    expect(forceClock("1999-12-27T23:20:00", "00:00")).toBe("1999-12-28T00:00:00");
    expect(forceClock("1999-12-31T23:59:00", "00:00")).toBe("2000-01-01T00:00:00");
    expect(forceClock("1999-12-28T01:10:00", "02:22")).toBe("1999-12-28T02:22:00");
  });
  it("읽을 수 없으면 null", () => {
    expect(forceClock(null, "00:00")).toBeNull();
    expect(forceClock("1999-12-28T01:10:00", "새벽")).toBeNull();
  });
  it("시각 고정 단계 뒤에 온 쪽지는 고정된 시각으로 찍힌다", () => {
    const ev = (step: Record<string, unknown>) => ({ type: "sse", event: { type: "event", event_id: "ev", ...step } }) as unknown as Parameters<typeof reduce>[1];
    let s = reduce(initialGameState, { type: "session", session: { ...base, game_clock: "1999-12-27T23:20:00" } });
    s = reduce(s, ev({ step: "clock", mode: "force", time: "00:00" }));
    s = reduce(s, ev({ step: "system_msg", text: "쪽지가 도착했습니다. (보낸 사람: HGXWCH)" }));
    expect(s.session?.game_clock).toBe("1999-12-28T00:00:00");
    expect(s.notes[0]?.at).toBe("00:00");
  });
});

it("모뎀 화면의 독백은 메인 메뉴로 가면 걷힌다 (상태를 다시 읽어 옮겨 갈 때도)", () => {
  const at = (screen: string) => ({ screen }) as unknown as NonNullable<typeof initialGameState.session>;
  const modem = { ...initialGameState, session: at("modem"), log: [{ kind: "aside" as const, text: "삼수." }] };
  expect(reduce(modem, { type: "session", session: at("modem") }).log).toHaveLength(1);
  expect(reduce(modem, { type: "session", session: at("main_menu") }).log).toEqual([]);
});

it("선이 끊기면 입력 중 표시를 걷는다", () => {
  const typing = reduce(initialGameState, { type: "sse", event: { type: "npc_typing", handle: "별사탕", typing: true } });
  expect(typing.typing).toEqual(["별사탕"]);
  const down = reduce(typing, { type: "line_down", text: "끊김" });
  expect(down.typing).toEqual([]);
  expect(down.log.at(-1)).toEqual({ kind: "system", text: "끊김" });
});

it("게임 밖 안내는 밤이 넘어가도 닫을 때까지 남는다", () => {
  const s = { ...initialGameState, outside: "[게임 밖 안내] 109" };
  const next = reduce(s, { type: "night", session: {} as SessionState, monologue: [] });
  expect(next.outside).toBe(s.outside);
  expect(reduce(next, { type: "outside_close" }).outside).toBeNull();
});
