import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { initialGameState, reduce } from "../game/state";
import { Letter } from "./Letter";
import { ChatRoom } from "./ChatRoom";
import { parseNoteInput } from "./NoteBox";

afterEach(cleanup);

it("입력을 쪽지함 명령으로 읽는다", () => {
  expect(parseNoteInput("2")).toEqual({ kind: "read", no: 2 });
  expect(parseNoteInput("지우기 3")).toEqual({ kind: "delete", no: 3 });
  expect(parseNoteInput("/지우기3")).toEqual({ kind: "delete", no: 3 });
  expect(parseNoteInput("0")).toEqual({ kind: "back" });
  expect(parseNoteInput("안녕")).toBeNull();
});

it("받은 쪽지는 밤이 바뀌어도 남고, 지워도 번호가 겹치지 않는다", () => {
  const note = (text: string) => ({ type: "sse" as const, event: { type: "event", event_id: "e", step: "note_from", handle: "별사탕", text } as never });
  let s = reduce(initialGameState, note("하나"));
  s = reduce(s, note("둘"));
  s = reduce(s, { type: "note_delete", n: 2 });
  s = reduce(s, note("셋"));
  expect(s.notes.map((x) => [x.n, x.text])).toEqual([
    [1, "하나"],
    [3, "셋"],
  ]);
  s = reduce(s, { type: "night", session: null as never, monologue: [] });
  expect(s.notes).toHaveLength(2);
  s = reduce(s, { type: "note_read", n: 3 });
  expect(s.notes.find((x) => x.n === 3)?.read).toBe(true);
});

it("대화방에서 /쪽지로 쪽지함을 열어 읽고 지우고, 0으로 대화방에 돌아온다 (서버에 보내지 않는다)", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    return { ...res, state: { ...res.state, connected: true, screen: "chat_room" } };
  });
  vi.spyOn(api, "events").mockImplementation(async function* () {
    yield { type: "event", event_id: "ev_a", step: "note_from", handle: "브릿팝", text: "받은 거 그대로 보냄. 나 7명 채워야 됨." } as never;
    yield { type: "event", event_id: "ev_b", step: "note_from", handle: "별사탕", text: "이거 또 왔어용ㅠ" } as never;
  });
  const sent = vi.spyOn(api, "action");
  const said = vi.spyOn(api, "sendMessage");
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <ChatRoom />
    </GameProvider>,
  );
  const type = async (t: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: t } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  await screen.findByText(/쪽지 \/쪽지 \(새 2\)/);
  await type("/쪽지");
  await type("안녕");
  expect(document.body.textContent).toContain("명령을 확인하십시오.");
  await screen.findByText("쪽지함 (2통, 새 쪽지 2통)");
  await type("2");
  await screen.findByText(/^보낸 사람 : 별사탕/);
  await type("0");
  await screen.findByText("쪽지함 (2통, 새 쪽지 1통)");
  await type("지우기 1");
  await screen.findByText("쪽지함 (1통, 새 쪽지 0통)");
  expect(document.body.textContent).not.toContain("브릿팝 ");
  await type("0");
  await waitFor(() => expect(document.querySelector("[data-notebox]")).toBeNull());
  expect(sent.mock.calls.filter(([a]) => a.type !== "input_trace")).toEqual([]);
  expect(said).not.toHaveBeenCalled();
});

it("펴 보지 않은 편지는 안내줄에 새 편지로 보이고, 편지를 펴면 빠진다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    return { ...res, state: { ...res.state, session_id: "fresh-letters", letters: ["v1", "v2"] } };
  });
  vi.spyOn(api, "getLetter").mockImplementation(async (version) => ({ version, header: "편지", lines: [], footer: "", received_at: "1999-12-28T00:00", from_handle: "HGXWCH" }) as never);
  const room = () => render(<GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}><ChatRoom /></GameProvider>);
  room();
  await screen.findByText("편지 /편지 (새 2)");
  cleanup();
  render(<GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}><Letter /></GameProvider>);
  await screen.findByRole("document"); // 마지막 편지부터 편다
  cleanup();
  room();
  await screen.findByText("편지 /편지 (새 1)");
});
