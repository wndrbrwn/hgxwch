import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { initialGameState } from "../game/state";
import type { SessionState } from "../api/types";
import { answers, boiled, BOIL_MS, chores, label, newNight, settle, steamy, STEEP_MS, twice, use, type Ctx } from "./chores";
import { apply, forward, AO, innerSize, MeshBuilder, NEAR, rayBox, STRIDE, viewProjection, VIS, type V3 } from "./engine";
import { loft, tube } from "../scenes/people";
import { bake, Occluders } from "./bake";
import { roomInfo } from "./info";
import { osdClock, Room, wrapCols } from "./Room";
import { BOUNDS, deskCamera, DOOR, doorModel, EYE, CARD_AT, SCREEN, SOLIDS, SPOTS, STAND } from "./room";
import { canSleep, inkOf, knocking, strange } from "./strange";
import { crouched, facing, FEET_EVERY, feetAt, mix, pick, stepCamera, STOP_X } from "./walk";

afterEach(cleanup);
const tile = { layer: 0, u: 0, v: 0, w: 1, h: 1 };
const toNdc = (cam: Parameters<typeof viewProjection>[0], aspect: number, p: V3) => {
  const m = viewProjection(cam, aspect);
  const w = m[3]! * p[0] + m[7]! * p[1] + m[11]! * p[2] + m[15]!;
  const [x, y] = apply(m, p);
  return [x / w, y / w];
};

describe("엔진", () => {
  it("면의 법선은 보이는 쪽을 향한다", () => {
    const b = new MeshBuilder().quad([0, 1, 0], [1, 1, 0], [1, 0, 0], [0, 0, 0], tile, { cell: 9 });
    expect(b.data.length).toBe(6 * STRIDE);
    expect(b.data.slice(3, 6)).toEqual([0, 0, 1]);
  });
  it("위가 한 점인 세모 면(컵 뚜껑, 어깨 끝)도 법선이 있다", () => {
    const d = new MeshBuilder().cylinder(0, 0, 0, 1, 1, 1, tile, tile, {}, 6).data;
    for (let i = 0; i < d.length; i += STRIDE) expect(Math.hypot(d[i + 3]!, d[i + 4]!, d[i + 5]!)).toBeCloseTo(1);
  });
  it("상자의 모든 면은 바깥을 향한다", () => {
    const d = new MeshBuilder().box([-1, -1, -1], [1, 1, 1], tile, { cell: 9 }).data;
    expect(d.length / STRIDE).toBe(36);
    for (let i = 0; i < d.length; i += STRIDE) {
      const dot = d[i]! * d[i + 3]! + d[i + 1]! * d[i + 4]! + d[i + 2]! * d[i + 5]!;
      expect(dot).toBeCloseTo(1);
    }
  });
  it("안쪽 해상도는 세로 540줄에 화면 비율을 따르고, 작은 창보다 크게 그리지 않는다", () => {
    expect(innerSize(1600, 900)).toEqual([960, 540]);
    expect(innerSize(400, 300)).toEqual([400, 300]);
    expect(innerSize(0, 0)).toEqual([720, 540]);
  });
  it("모서리 깎은 상자도 모든 면이 바깥을 향한다", () => {
    const d = new MeshBuilder().rbox([-1, -1, -1], [1, 1, 1], 0.2, tile, { cell: 9 }).data;
    for (let i = 0; i < d.length; i += STRIDE) {
      expect(Math.hypot(d[i + 3]!, d[i + 4]!, d[i + 5]!)).toBeCloseTo(1);
      expect(d[i]! * d[i + 3]! + d[i + 1]! * d[i + 4]! + d[i + 2]! * d[i + 5]!).toBeGreaterThan(0.5);
    }
  });
  it("컵 뚜껑, 대 끝, 통의 마개도 모두 바깥을 향한다 (뒤집히면 속이 비어 보인다)", () => {
    const shapes: [string, MeshBuilder, V3][] = [
      ["cylinder", new MeshBuilder().cylinder(0, 0, 0, 0.8, 1, 1, tile, tile, {}, 8), [0, 0.5, 0]],
      ["limb", new MeshBuilder().limb([0, 0, 0], [0.3, 1, 0.2], 0.4, 0.3, tile), [0.15, 0.5, 0.1]],
      ["limb 가로", new MeshBuilder().limb([0, 0, 0], [1, 0, 0], 0.3, 0.3, tile), [0.5, 0, 0]],
    ];
    const people = [new MeshBuilder(), new MeshBuilder()] as const;
    loft(people[0], [[0, 0.5, 0.4], [1, 0.6, 0.5]], tile);
    tube(people[1], [0, 0, 0], [0, 1, 0], 0.4, 0.3, tile);
    shapes.push(["loft", people[0], [0, 0.5, 0]], ["tube", people[1], [0, 0.5, 0]]);
    for (const [name, b, c] of shapes)
      for (let i = 0; i < b.data.length; i += STRIDE * 3) {
        const v = (k: number): V3 => [b.data[i + k * STRIDE]!, b.data[i + k * STRIDE + 1]!, b.data[i + k * STRIDE + 2]!];
        const [p, q, r] = [v(0), v(1), v(2)];
        const [e, f] = [[q[0] - p[0], q[1] - p[1], q[2] - p[2]], [r[0] - p[0], r[1] - p[1], r[2] - p[2]]] as const;
        const n = [e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!];
        const out = n[0]! * (p[0] - c[0]) + n[1]! * (p[1] - c[1]) + n[2]! * (p[2] - c[2]);
        expect(out, name).toBeGreaterThanOrEqual(-1e-6);
      }
  });
  it("그림자 굽기: 탁자 밑은 어둡고 등불이 가려진다. 탁자 위는 환하다", () => {
    const floor = new MeshBuilder().quad([-2, 0, -2], [2, 0, -2], [2, 0, 2], [-2, 0, 2], tile, { cell: 0.25 });
    const table = new MeshBuilder().box([-0.5, 0.4, -0.5], [0.5, 0.45, 0.5], tile);
    const occ = new Occluders([floor, table]);
    const o = { lights: [{ pos: [0, 2, 0] as const, half: [0.1, 0, 0.1] as const }] };
    bake(floor, occ, o);
    bake(table, occ, o);
    const near = (b: MeshBuilder, x: number, z: number, up: boolean) => {
      for (let i = 0; i < b.data.length; i += STRIDE) if (Math.hypot(b.data[i]! - x, b.data[i + 2]! - z) < 0.05 && (!up || b.data[i + 4]! > 0.9)) return [b.data[i + AO]!, b.data[i + VIS]!];
      throw new Error("꼭짓점 없음");
    };
    const [under, underVis] = near(floor, 0, 0, true);
    const [open, openVis] = near(floor, 1.5, 1.5, true);
    expect(under!).toBeLessThan(open! - 0.25);
    expect([underVis, openVis]).toEqual([0, 1]);
    expect(near(table, 0.5, 0.5, true)[1]).toBe(1);
  });
  it("광선은 앞에 있는 상자에만 닿는다", () => {
    const box = { min: [-1, -1, -3], max: [1, 1, -2] } as const;
    expect(rayBox([0, 0, 0], forward(0, 0), box)).toBeCloseTo(2);
    expect(rayBox([0, 0, 0], forward(Math.PI, 0), box)).toBeNull();
  });
});

describe("방", () => {
  it.each([[960, 1080], [480, 720], [720, 900]])("앉은 자리에서 3D 화면이 DOM 화면(%i/%i)과 겹친다", (cssH, viewH) => {
    const cam = deskCamera(cssH, viewH);
    const [, top] = toNdc(cam, 16 / 9, [0, SCREEN.c[1] + SCREEN.h / 2, SCREEN.c[2]]);
    expect(top).toBeCloseTo(cssH / viewH, 3);
    expect(cam.pos[2] - SCREEN.c[2]).toBeGreaterThan(NEAR);
  });
  it("일어선 자리는 비어 있고, 어디로 걸어도 벽과 가구 안으로 들어가지 않는다", () => {
    for (let a = 0; a < 16; a++) {
      let cam = { ...STAND, yaw: (a / 16) * Math.PI * 2 };
      for (let i = 0; i < 200; i++) cam = stepCamera(cam, { forward: 1, side: i % 40 < 20 ? 1 : -1, turn: 0 }, 0.05);
      const [x, , z] = cam.pos;
      expect(x > BOUNDS.x0 && x < BOUNDS.x1 && z > BOUNDS.z0 && z < BOUNDS.z1).toBe(true);
      expect(SOLIDS.some((s) => x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1)).toBe(false);
    }
  });
  it("모든 물건은 걸어가서 키보드만으로 고를 수 있다", () => {
    for (const s of SPOTS) {
      const c = [0, 1, 2].map((i) => (s.box.min[i]! + s.box.max[i]!) / 2);
      let found = false;
      for (let x = -1.6; x <= 1.6 && !found; x += 0.1)
        for (let z = -1.8; z <= 1.8 && !found; z += 0.1) {
          if (SOLIDS.some((q) => x > q.x0 - 0.18 && x < q.x1 + 0.18 && z > q.z0 - 0.18 && z < q.z1 + 0.18)) continue;
          const yaw = Math.atan2(-(c[0]! - x), -(c[2]! - z));
          for (const pitch of [0, -0.25, Math.atan2(c[1]! - 1.5, Math.hypot(c[0]! - x, c[2]! - z))]) if (pick({ ...STAND, pos: [x, 1.5, z], yaw, pitch }) === s.id) found = true;
        }
      expect(found, s.id).toBe(true);
    }
  });
  it("문은 방 안쪽으로 열린다", () => {
    expect(apply(doorModel(1), [-(DOOR.x1 - DOOR.x0), 1, 0])[2]).toBeLessThan(2);
  });
  it("카메라는 시작과 끝을 정확히 지난다", () => {
    const d = deskCamera(720, 900);
    expect(mix(d, STAND, 0)).toEqual(d);
    expect(mix(d, STAND, 1).pos).toEqual(STAND.pos);
  });
});

describe("틀어지는 것", () => {
  const at = (h: string, day = "28") => `1999-12-${day}T${h}:00`;
  it("첫 밤은 평범하고, 밤이 갈수록 문이 더 벌어진다", () => {
    expect(strange("n1", at("23:30", "27"))).toMatchObject({ feet: "pass", ajar: 0, memoExtra: null, calendar: 1999 });
    const ajar = ["n1", "n2", "n3", "n4"].map((n) => strange(n, at("02:30")).ajar);
    expect(ajar).toEqual([...ajar].sort((a, b) => a - b));
    expect(new Set(ajar).size).toBe(4);
  });
  it("02:22 뒤에는 골목에 아무도 없다. 넷째 밤만 구두가 서 있다", () => {
    for (const n of ["n1", "n2", "n3"]) expect(strange(n, at("02:22")).feet).toBe("none");
    expect(strange("n4", at("23:00"))).toMatchObject({ feet: "stand", shoes: "dress" });
  });
  it("펜선은 밤마다 짙어지고 02:22으로 갈수록 번진다", () => {
    const base = ["n1", "n2", "n3", "n4"].map((n) => inkOf(n, at("23:30"), false));
    expect(base).toEqual([...base].sort((a, b) => a - b));
    const n = (h: string) => inkOf("n2", at(h), false);
    expect([n("01:30"), n("02:00"), n("02:22")]).toEqual([n("01:30"), n("02:00"), n("02:22")].sort((a, b) => a - b));
    expect(inkOf("n4", at("02:30"), true)).toBeLessThanOrEqual(1);
  });
  it("멈추는 밤에는 창 앞에서 서고, 디딘 발은 땅에 있다", () => {
    let stopped = 0;
    for (let t = 0; t < FEET_EVERY; t += 0.1) {
      const f = feetAt("stop", t);
      if (f && !f.moving) {
        stopped++;
        expect(Math.abs(f.feet[0].x - STOP_X)).toBeLessThan(0.2);
      }
      if (f) expect(Math.min(f.feet[0].y, f.feet[1].y)).toBeCloseTo(0);
    }
    expect(stopped).toBeGreaterThan(80);
    expect(feetAt("none", 10)).toBeNull();
  });
});

describe("방에서 하는 일", () => {
  const ctx = (o: Partial<Ctx> = {}): Ctx => ({ night: "n1", connected: true, now: 0, odd: strange("n1", null), ajar: false, clues: [], feetVisible: false, knock: false, sleepy: false, air: "talk", fogged: false, handle: "철수", ...o });
  it("컵라면: 물을 올리고, 끓으면 붓고, 익으면 먹는다", () => {
    let s = use("ramen", newNight(), ctx()).state;
    expect(boiled(s, BOIL_MS - 1)).toBe(false);
    expect(use("ramen", s, ctx({ now: 10 })).state).toBe(s);
    s = use("ramen", s, ctx({ now: BOIL_MS })).state;
    s = settle(s, BOIL_MS + STEEP_MS);
    expect(s.ramen).toBe("ready");
    s = use("ramen", s, ctx()).state;
    expect(chores(s, strange("n1", null)).find((c) => c.text === "컵라면")!.done).toBe(true);
  });
  it("문: 잠그고, 다시 열면 내다보고, 닫는다", () => {
    const a = use("door", newNight(), ctx());
    expect(a.state.locked).toBe(true);
    const b = use("door", a.state, ctx());
    expect(b.state.doorOpen).toBe(true);
    expect(b.lines.join()).toContain("두 켤레");
    expect(use("door", b.state, ctx()).state.doorOpen).toBe(false);
  });
  it("잠근 문이 벌어져 있으면 설명 없이 닫는다", () => {
    const u = use("door", { ...newNight(), locked: true }, ctx({ ajar: true }));
    expect(u.lines).toEqual(["잠갔는데."]);
    expect(label("door", u.state, ctx({ ajar: true }))).toBe("문 닫기");
  });
  it("테이프: 둘째 밤부터 이불 밑 리모컨에서 건전지를 빼면 틀 수 있다", () => {
    expect(use("bed", newNight(), ctx()).state.battery).toBe(false);
    expect(use("cassette", newNight(), ctx()).tape).toBeUndefined();
    const s = use("bed", newNight(), ctx({ night: "n2" })).state;
    const on = use("cassette", s, ctx({ night: "n2" }));
    expect(on).toMatchObject({ tape: "play", state: { playing: true } });
    expect(use("cassette", on.state, ctx({ night: "n2" })).tape).toBe("stop");
    expect(newNight(on.state)).toMatchObject({ battery: true, playing: false });
  });
  it("물이 끓으면 창에 김이 서리고, 쓴 글씨는 다음 밤에 둘이 된다. 문질러도 하나는 남는다", () => {
    const boiling = use("ramen", newNight(), ctx()).state;
    expect([steamy(newNight(), 0), steamy(boiling, 0), steamy(boiling, BOIL_MS)]).toEqual([false, false, true]);
    // 김이 없거나 대화명이 없으면 창은 커튼일 뿐이다
    expect(label("window", boiling, ctx())).toBe("커튼 치기");
    expect(label("window", boiling, ctx({ fogged: true, handle: null }))).toBe("커튼 치기");
    const c1 = ctx({ fogged: true });
    expect(label("window", boiling, c1)).toBe("손가락으로 쓰기");
    const wrote = use("window", boiling, c1).state;
    expect(wrote.glass).toEqual({ text: "철수", night: 1, own: true });
    expect(twice(wrote, "n1")).toBe(false);
    expect(label("window", wrote, c1)).toBe("커튼 치기");
    const next = newNight(wrote);
    const c2 = ctx({ night: "n2", fogged: true });
    expect(twice(next, "n2")).toBe(true);
    expect(label("window", { ...next, curtain: true }, c2)).toBe("커튼 걷기");
    expect(label("window", next, c2)).toBe("문지르기");
    const wiped = use("window", next, c2);
    expect(wiped.lines).toEqual(["문질렀다.", "하나는 안 지워진다."]);
    expect(wiped.state.glass?.own).toBe(false);
    expect(twice(wiped.state, "n2")).toBe(true);
    expect(label("window", wiped.state, c2)).toBe("커튼 치기");
  });
  it("야광별은 올려다보아야 보이고, 셋째 밤부터 하나가 더 있다. 불을 꺼야 센다", () => {
    expect(pick({ ...STAND, pitch: 0.95 })).toBe("ceiling");
    expect(pick({ ...STAND, pitch: 0 })).not.toBe("ceiling");
    const dark = use("light", newNight(), ctx()).state;
    expect(use("ceiling", newNight(), ctx({ odd: strange("n3", null) })).lines).toEqual(["야광별이다.", "일곱 개 붙였다."]);
    expect(["n1", "n2", "n3", "n4", "n5"].map((n) => use("ceiling", dark, ctx({ odd: strange(n, null) })).lines[0])).toEqual(["일곱 개다.", "일곱 개다.", "여덟 개다.", "여덟 개다.", "여덟 개다."]);
  });
  it("답안지: 하룻밤에 세 문제. 셋째 밤에는 나머지가, 넷째 밤에는 전부 4번이다", () => {
    const n1 = ctx();
    let s = newNight();
    expect(label("sheet", s, n1)).toBe("한 문제 풀기");
    expect(use("sheet", s, n1).lines).toEqual(["시험은 지난달에 끝났다.", "풀다 만 모의고사다.", "1번 문제, 답 3번."]);
    for (let i = 0; i < 5; i++) s = use("sheet", s, n1).state;
    expect(s.sheet).toEqual({ done: 3, night: 1, tonight: 3 });
    expect(label("sheet", s, n1)).toBe("답안지");
    s = use("sheet", newNight(s), ctx({ night: "n2" })).state;
    const mine = answers(s, strange("n2", null));
    expect(mine.filter(Boolean)).toHaveLength(4);
    expect(mine).not.toContain(4);
    const n3 = ctx({ night: "n3", odd: strange("n3", null) });
    expect(use("sheet", s, n3)).toEqual({ state: s, lines: ["스무 문제가 다 칠해져 있다.", "나는 4번까지 풀었다."] });
    expect(answers(s, n3.odd)).toEqual([...mine.slice(0, 4), ...Array(16).fill(4)]);
    expect(new Set(answers(s, strange("n4", null)))).toEqual(new Set([4]));
  });
  it("답안지를 볼 때는 다가가 쪼그려 앉아 답안지를 본다", () => {
    for (const pos of [[1, EYE, 0.8], [-0.2, EYE, 0.25], [-0.6, EYE, -0.6]] as const) {
      const low = crouched({ ...STAND, pos: [...pos] }, CARD_AT);
      expect(low.pos[1]).toBeLessThan(1);
      expect(SOLIDS.some((q) => low.pos[0] > q.x0 && low.pos[0] < q.x1 && low.pos[2] > q.z0 && low.pos[2] < q.z1)).toBe(false);
      expect(pick(low)).toBe("sheet");
    }
  });
  it("창에 쓸 때는 창 한가운데를 본다", () => {
    const cam = facing({ ...STAND, yaw: 2 }, "window");
    const f = forward(cam.yaw, cam.pitch);
    const box = SPOTS.find((s) => s.id === "window")!.box;
    const to = [0, 1, 2].map((k) => (box.min[k]! + box.max[k]!) / 2 - cam.pos[k]!);
    const n = Math.hypot(...to);
    expect(f[0] * to[0]! + f[1] * to[1]! + f[2] * to[2]!).toBeCloseTo(n, 5);
    expect(pick(cam)).toBe("window");
  });
  it("라디오는 건전지가 있어야 켜지고, 테이프와 같이 틀 수 없다", () => {
    expect(use("radio", newNight(), ctx()).state.radio).toBe(false);
    const tape = use("cassette", { ...newNight(), battery: true }, ctx()).state;
    const on = use("radio", tape, ctx());
    expect(on).toMatchObject({ tape: "stop", state: { radio: true, playing: false } });
    expect(use("cassette", on.state, ctx())).toMatchObject({ tape: "play", state: { radio: false, playing: true } });
    expect(use("radio", on.state, ctx()).state.radio).toBe(false);
    expect(newNight(on.state).radio).toBe(false);
  });
  it("방송이 없을 때 켜면 무엇이 들리는지 한 줄로 안다", () => {
    const s = { ...newNight(), battery: true };
    expect(use("radio", s, ctx({ air: "static" })).lines).toEqual(["지지직거린다."]);
    expect(use("radio", s, ctx({ air: "talk" })).lines).toEqual([]);
  });
  it("눕기: 02:30부터 불을 끄고 누울 수 있다. 그 전에는 눕지 않는다", () => {
    expect(canSleep("1999-12-28T02:22:00")).toBe(false);
    expect(canSleep("1999-12-28T02:30:00")).toBe(true);
    expect(canSleep("1999-12-27T23:30:00")).toBe(false);
    expect(use("bed", newNight(), ctx()).sleep).toBeUndefined();
    expect(use("bed", newNight(), ctx({ sleepy: true, night: "n3" }))).toMatchObject({ sleep: true, state: { light: false } });
  });
  it("노크는 셋째 밤 02:22 전에만 나고, 열어도 아무도 없다", () => {
    expect(knocking("n3", "1999-12-30T01:45:00")).toBe(true);
    for (const [n, h] of [["n3", "01:30"], ["n3", "02:22"], ["n2", "01:45"], ["n4", "01:45"]] as const) expect(knocking(n, `1999-12-30T${h}:00`)).toBe(false);
    const u = use("door", { ...newNight(), locked: true }, ctx({ night: "n3", knock: true }));
    expect(u.state).toMatchObject({ doorOpen: true, opened: true });
    expect(u.lines[0]).toBe("아무도 없다.");
  });
  it("모든 물건에 이름이 있고 만지면 오류가 없다", () => {
    for (const night of ["n1", "n2", "n3", "n4", "n5"])
      for (const s of SPOTS) {
        const c = ctx({ night, odd: strange(night, "1999-12-30T02:40:00"), clues: [{ id: "c_x", name: "이름" }] });
        expect(label(s.id, newNight(), c)).not.toBe("");
        expect(use(s.id, newNight(), c).lines.every((l) => l.length > 0)).toBe(true);
      }
  });
  it("새 밤에는 할 일이 다시 비고 불이 켜져 있다. 커튼은 그대로다", () => {
    const n = newNight({ ...newNight(), light: false, curtain: true, locked: true, ramen: "eaten" });
    expect(n).toMatchObject({ light: true, curtain: true, locked: false, ramen: "none" });
  });
});

describe("화면 연결", () => {
  const session = (o: Partial<SessionState>) => ({ ...initialGameState, session: { night: "n2", game_clock: "1999-12-29T01:00:00", connected: true, screen: "chat_room", clues: [], ...o } as unknown as SessionState });
  it("접속 중인 통신 화면에서만 일어날 수 있다", () => {
    expect(roomInfo(session({})).canStand).toBe(true);
    expect(roomInfo(session({ screen: "modem" })).canStand).toBe(false);
    expect(roomInfo(session({ screen: "room_vhs" })).canStand).toBe(false);
    expect(roomInfo(session({ screen: "offline" }))).toMatchObject({ canStand: false, elsewhere: true });
  });
  it("형광등을 끄는 연출이면 방 불도 꺼진다. 형광등만 남기는 연출에서는 켜져 있다", () => {
    const duck = (l: string) => roomInfo({ ...session({}), duck: { layers: [l], off: [l], sec: 1, hold: false, oneByOne: false } }).dim;
    expect(duck("fluorescent")).toBe(true);
    expect(duck("all")).toBe(true);
    expect(duck("all_but_fluorescent")).toBe(false);
    expect(duck("keyboard_others")).toBe(false);
  });
  it("모니터 폭에 맞춰 줄을 나누고 캠코더 시각을 쓴다", () => {
    expect(wrapCols("가나다라", 5)).toEqual(["가나", "다라"]);
    // 선 글자는 한 칸, ★은 두 칸 (통신 화면과 같은 폭)
    expect(wrapCols("────", 5)).toEqual(["────"]);
    expect(wrapCols("★★★", 5)).toEqual(["★★", "★"]);
    expect(osdClock("1999-12-29T02:22:00")).toBe("1999.12.29  AM  2:22");
    expect(osdClock(null)).toBe("");
  });
  it("WebGL이 없으면 방 없이 통신 화면만 보인다", () => {
    render(<Room info={roomInfo(session({}))}><p>통신</p></Room>);
    expect(screen.getByText("통신")).toBeTruthy();
    expect(document.querySelector(".room-on")).toBeNull();
    expect(screen.queryByText("F2 일어나기")).toBeNull();
    // 일어설 방이 없으면 F2나 바깥을 눌러도 입력이 잠기지 않는다
    fireEvent.keyDown(window, { key: "F2" });
    expect(document.querySelector("[data-away]")).toBeNull();
    expect(document.querySelector(".room-desk")!.hasAttribute("inert")).toBe(false);
  });
});
