import { initialGameState, reduce, type GameState } from "../../game/state";
import type { SseEvent } from "../types";
import recorded from "./tour.json";
import { HELP_HURT, helpFor } from "./tourHelp";
import { bodyAt, nameTour, TourApiClient, type TourData, type TourStop } from "./tour";

const data = recorded as unknown as TourData;
const player = { handle: "나*그$네", name: "김\"견" };
const FAST = 1e6;

/** 스트림을 조건이 될 때까지 받아 화면 상태에 넣는다 */
async function watch(api: TourApiClient, from: GameState, until: (s: GameState, e: SseEvent) => boolean): Promise<GameState> {
  const ctrl = new AbortController();
  let s = from;
  for await (const event of api.events(ctrl.signal)) {
    s = reduce(s, { type: "sse", event });
    if (until(s, event)) ctrl.abort();
  }
  return s;
}
async function open(stop: TourStop) {
  const api = new TourApiClient(data, { stop, player, speed: FAST });
  const session = (await api.createSession()).state;
  return { api, s: reduce(initialGameState, { type: "session", session }) };
}
const enter = async (api: TourApiClient) => {
  await api.action({ type: "move", screen: "main_menu" });
  await api.action({ type: "move", screen: "chat_room" });
  return reduce(initialGameState, { type: "session", session: await api.getState() });
};

describe("확인용 시험판 재생", () => {
  it("적을 때 쓴 이름은 플레이어의 이름으로 바뀐다", () => {
    const text = JSON.stringify(nameTour(data, player));
    expect(text).not.toContain(data.handle);
    expect(text).not.toContain(data.name);
    expect(JSON.stringify(data)).toContain(data.handle);
  });

  it.each(["n1", "n2", "n3", "n4"] as const)("%s: 새벽 네 시까지 흐르고 다음 밤으로 넘어간다", async (night) => {
    const { api } = await open(night);
    const s = await watch(api, await enter(api), () => false);
    expect(s.session?.connected).toBe(false);
    expect(s.session?.game_clock).toMatch(/T04:00/);
    expect(s.session?.room?.members ?? [player.handle]).toContain(player.handle);
    const next = await api.advance();
    expect(next.state.night).toBe(`n${Number(night[1]) + 1}`);
    expect(next.state.handle).toBe(player.handle);
    for (const v of next.state.letters) await expect(api.getLetter(v)).resolves.toBeTruthy();
  });

  it("대화방 밖에서는 시계만 가고 이야기 줄은 기다린다", async () => {
    const { api } = await open("n1");
    await api.action({ type: "move", screen: "main_menu" });
    const got: SseEvent[] = [];
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 500);
    for await (const e of api.events(ctrl.signal)) got.push(e);
    expect(got.every((e) => e.type === "state_patch" && !e.patch.room && !e.patch.letters)).toBe(true);
  });

  it("PC방은 도착하기 직전부터, 자정은 선택지까지 이어진다", async () => {
    const pc = await open("pcbang");
    expect((await watch(pc.api, pc.s, (s) => !!s.session?.scene)).session?.scene).toBe("sc_pcbang");
    const mid = await open("midnight");
    const s = await watch(mid.api, mid.s, (x) => x.stage.choice !== null);
    expect(s.stage.choice?.map((c) => c.id)).toEqual(["mc_send", "mc_keep", "mc_tell", "mc_page"]);
    const end = await mid.api.choose({ choice: "mc_page", recipients: [], reply_text: "들려요" });
    expect(end.ending).toBe("D");
    expect(end.state.handle).toBe(player.handle);
  });

  it("마지막 밤에 끊으면 집을 나서는 장면으로 간다", async () => {
    const { api } = await open("n5");
    const from = await enter(api);
    await expect(api.advance()).rejects.toMatchObject({ status: 409, body: { code: "quit_interrupted" } });
    expect((await watch(api, from, (s) => s.session?.screen === "offline")).session?.screen).toBe("offline");
  });

  it("끊긴 밤은 배드 엔딩으로 간다", async () => {
    const { api, s } = await open("bad");
    expect((await watch(api, s, () => false)).session?.ending).toBe("bad");
  });

  it("방명록에 남긴 글은 그 자리에 남고, 다음 밤에 답글이 달려 있다", async () => {
    const api = new TourApiClient(data, { speed: FAST, player, stop: "n2" });
    const rows = async () => (await api.getHomepage("hp_guestbook")).html.split("<tr>").slice(2);
    const before = (await rows()).length;
    expect((await api.action({ type: "sign_guestbook", text: "<b>안녕" })).accepted).toBe(true);
    expect((await api.action({ type: "sign_guestbook", text: "하나 더" })).accepted).toBe(false);
    expect((await rows())[0]).toContain("<td>12/28</td><td>&lt;b&gt;안녕</td>");
    expect(await rows()).toHaveLength(before + 1);
    await api.advance();
    expect((await rows())[1]).toContain("<td>은하수</td><td>12/29</td>");
  });

  it("둘째 밤에 별사탕이 주소를 말하면 홈페이지가 열리고, 다음 밤에도 열려 있다", async () => {
    const { api } = await open("n2");
    expect((await api.getState()).unlocked_areas).not.toContain("homepage_galaxy");
    const s = await watch(api, await enter(api), (v) => v.session!.unlocked_areas.includes("homepage_galaxy"));
    expect(JSON.stringify(s.log)).toContain("~galaxy");
    await api.advance();
    expect((await api.getState()).unlocked_areas).toContain("homepage_galaxy");
  });

  it("정말 힘들다는 말에는 실제 상담 안내가 먼저 뜨고, 방명록에서는 답글이 달리지 않는다", async () => {
    const api = new TourApiClient(data, { speed: FAST, player, stop: "n2" });
    const said: SseEvent[] = [];
    for await (const e of api.sendMessage({ channel: "room", text: "그냥 죽고 싶어요", client_msg_id: "h" })) said.push(e);
    expect(said[0]).toEqual({ type: "system", text: HELP_HURT });
    const res = await api.action({ type: "sign_guestbook", text: "죽 고 싶 어 요" });
    expect(res.events).toEqual([{ type: "system", text: HELP_HURT }]);
    await api.advance();
    expect((await api.getHomepage("hp_guestbook")).html).not.toContain("읽었습니다.");
    for (const t of ["자해했어요", "약 먹고 죽을래", "죽어버릴까", "뛰어내리고 싶다"]) expect(helpFor(t)).toBe(HELP_HURT);
    for (const t of ["귀여워 죽겠네", "상우가 죽고 싶다고 했어요?", "죽을 먹었어요", "게임하다 죽었어"]) expect(helpFor(t)).toBeNull();
  });

  it("방에 있는 사람만 대답한다", async () => {
    const { api } = await open("n1");
    await enter(api);
    const got: SseEvent[] = [];
    for await (const e of api.sendMessage({ channel: "room", text: "안녕하세요", client_msg_id: "1" })) got.push(e);
    expect(got).toEqual([]);
  });
});

it("아직 달리지 않은 꼬리말은 보이지 않는다", async () => {
  const body = "본문\n\n---\n[꼬리말]\n가 : 하나 (12/29 23:05)\n나 : 둘 (01/01 00:10)";
  expect(bodyAt(body, "1999-12-29 22:00", "1999-12-29 23:00")).toBe("본문");
  expect(bodyAt(body, "1999-12-29 22:00", "1999-12-29 23:05")).toBe("본문\n\n---\n[꼬리말]\n가 : 하나 (12/29 23:05)");
  expect(bodyAt(body, "1999-12-29 22:00", "2000-01-01 00:10")).toBe(body);
  // 적어 둔 글로도: 셋째 밤 첫머리에 읽으면 그 밤 11시 뒤의 꼬리말이 없다
  const { api } = await open("n3");
  const { posts } = await api.searchBbs("출근중 아저씨 연락", 1);
  const r = await api.action({ type: "read_post", post_id: posts[0]!.id });
  expect(r.post?.body).toContain("12/29 22:31");
  expect(r.post?.body).not.toContain("12/29 23:05");
});
