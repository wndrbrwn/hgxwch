import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { RuleNote } from "./RuleNote";
import { applyNoteCommand, diffLetters, parseAccuse } from "./ruleNote";
import type { LetterView } from "../api/types";

afterEach(cleanup);

const L = (version: string, lines: [number, string | null, boolean?][]): LetterView => ({
  version,
  from_handle: "",
  received_at: "1999-12-28T00:00",
  corruption: 0,
  header: "",
  footer: "",
  lines: lines.map(([no, text, struck]) => ({ no, text, struck: !!struck })),
});

describe("ruleNote 로직", () => {
  it("명령어를 항목으로 바꾸고 기존 값은 보존한다", () => {
    const notes = [{ rule_no: 3, status: "fake" as const, memo: "m", accused: false }];
    expect(applyNoteCommand("3 작성자 별사탕", [1, 2, 3], notes)).toMatchObject({ rule_no: 3, status: "fake", memo: "m", author_guess: "별사탕" });
    expect(applyNoteCommand("3 작성자 없음", [3], [])?.author_guess).toBe("none");
    expect(applyNoteCommand("2 진짜", [2], [])?.status).toBe("real");
  });
  it("없는 번호나 잘못된 형식은 null", () => {
    expect(applyNoteCommand("9 진짜", [1], [])).toBeNull();
    expect(applyNoteCommand("1 몰라", [1], [])).toBeNull();
    expect(applyNoteCommand("그냥 글", [1], [])).toBeNull();
  });
  it("지목 명령은 규칙마다 한 번, 없음은 none", () => {
    expect(parseAccuse("3 지목 별사탕", [3], [])).toEqual({ rule_no: 3, accused_handle: "별사탕" });
    expect(parseAccuse("4 지목 없음", [4], [])).toEqual({ rule_no: 4, accused_handle: "none" });
    expect(parseAccuse("3 지목 별사탕", [3], [{ rule_no: 3, status: "unknown", memo: "", accused: true }])).toEqual({ error: "이미 지목한 규칙입니다." });
    expect(parseAccuse("9 지목 별사탕", [3], [])).toEqual({ error: "없는 규칙 번호입니다." });
    expect(parseAccuse("3 가짜", [3], [])).toBeNull();
  });
  it("버전 비교는 생김, 바뀜, 지워짐, 채워짐을 잡는다", () => {
    const a = L("v1", [[1, "가"], [2, "나"], [8, null]]);
    const b = L("v2", [[1, "가"], [2, "나다"], [3, "새"], [8, "채움"]]);
    expect(diffLetters(a, b)).toEqual(["2번 문장이 바뀜", "3번 생김", "8번 채워짐"]);
    expect(diffLetters(b, L("v3", [[1, "가", true], [2, "나다"], [3, "새"], [8, "채움"]]))).toEqual(["1번 지워짐"]);
  });
});

it("화면: 규칙에 가짜 표시를 하면 서버에 저장되고 목록에 나온다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: true });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <RuleNote />
    </GameProvider>,
  );
  await waitFor(() => expect(screen.getByText(/^3\./)).toBeTruthy());
  const input = screen.getByLabelText("입력");
  const type = async (v: string) => {
    await act(async () => {
      fireEvent.change(input, { target: { value: v } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  await type("3 가짜");
  await waitFor(() => expect(screen.getByText(/^3\..*\[가짜\]/)).toBeTruthy());
  await type("3 작성자 별사탕");
  await waitFor(() => expect(screen.getByText(/작성자:별사탕/)).toBeTruthy());
});

it("화면: 4막에서만 지목할 수 있고, 지목한 규칙에 표시가 붙으며 결과는 말하지 않는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  // Provider가 세션을 직접 만든다. 만든 직후 mock 세션을 4막으로 둔다
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    (api as unknown as { state: { act: number } }).state.act = 4;
    return { ...res, state: { ...res.state, act: 4 } };
  });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <RuleNote />
    </GameProvider>,
  );
  await waitFor(() => expect(screen.getByText(/^3\./)).toBeTruthy());
  expect(document.body.textContent).toContain("번호 지목");
  const input = screen.getByLabelText("입력");
  const type = async (v: string) => {
    await act(async () => {
      fireEvent.change(input, { target: { value: v } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  await type("3 지목 별사탕");
  await waitFor(() => expect(screen.getByText(/^3\..*\(지목함\)/)).toBeTruthy());
  expect(document.body.textContent).toContain("3번 규칙을 지목했습니다.");
  await type("3 지목 0000");
  expect(document.body.textContent).toContain("이미 지목한 규칙입니다.");
});

it("화면: /단서를 누르면 서버가 준 단서 이름과 설명이 펼쳐지고, 다시 누르면 접힌다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    const clues = [{ id: "c_count_7", name: "HGXWCH 7명", description: "전부 오늘 가입." }];
    (api as unknown as { state: { clues: typeof clues } }).state.clues = clues; // 다시 읽어도 같은 값
    return { ...res, state: { ...res.state, clues } };
  });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <RuleNote />
    </GameProvider>,
  );
  const pick = await screen.findByText("/단서 : 알게 된 것 (1)");
  fireEvent.click(pick);
  await screen.findByText("· HGXWCH 7명 : 전부 오늘 가입.");
  await act(async () => {}); // 다시 읽기가 끝난 뒤에도 그대로
  fireEvent.click(pick);
  expect(screen.queryByText("· HGXWCH 7명 : 전부 오늘 가입.")).toBeNull();
});

it("화면: 앞선 저장이 끝나기 전에 이어서 눌러도 앞의 선택이 지워지지 않는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <RuleNote />
    </GameProvider>,
  );
  await waitFor(() => expect(screen.getByText(/^3\./)).toBeTruthy());
  const input = screen.getByLabelText("입력");
  const type = (v: string) => {
    fireEvent.change(input, { target: { value: v } });
    fireEvent.submit(input.closest("form")!);
  };
  type("3 가짜");
  type("3 작성자 별사탕");
  await waitFor(() => expect(screen.getByText(/^3\..*\[가짜\] 작성자:별사탕/)).toBeTruthy());
});

it("화면: 결과 줄이 나오면 종이를 그 자리로 넘긴다", async () => {
  const top = vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("rn-page") ? 60 : 460;
  });
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const { container } = render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <RuleNote />
    </GameProvider>,
  );
  await waitFor(() => expect(screen.getByText(/^3\./)).toBeTruthy());
  fireEvent.click(screen.getByText(/^\/비교/));
  await screen.findByText("비교할 편지가 하나뿐입니다.");
  expect(container.querySelector(".rn-page")!.scrollTop).toBe(400);
  top.mockRestore();
});

it("편지를 읽지 못했으면 받은 편지가 없다고 하지 않는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const make = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (r) => {
    const res = await make(r);
    return { ...res, state: { ...res.state, letters: ["v1"] } };
  });
  const get = vi.spyOn(api, "getLetter").mockRejectedValue(new TypeError("network"));
  render(
    <GameProvider api={api}>
      <RuleNote />
    </GameProvider>,
  );
  await screen.findByText(/통신 상태가 고르지 않습니다/);
  expect(document.body.textContent).not.toContain("받은 편지가 없습니다");
  // 무엇을 치든 다시 읽는다
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "읽어" } });
  await act(async () => void fireEvent.submit(input.closest("form")!));
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
});

it("화면: 짐작을 적다가 새로 알게 되면 노트를 덮지 않아도 이름과 설명이 뜨고, 다음 줄을 치면 걷힌다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const action = api.action.bind(api);
  vi.spyOn(api, "action").mockImplementation(async (a) => {
    const res = await action(a);
    if (a.type !== "rule_note" || a.entry.status !== "unknown") return res; // 단서는 한 번만 풀린다
    const clue = { id: "c_tell", name: "별사탕의 버릇", description: "말끝마다 용을 붙인다." };
    (api as unknown as { state: { clues: (typeof clue)[] } }).state.clues = [clue];
    return { ...res, events: [...res.events, { type: "event", event_id: "tell_unlock", step: "clue", clue_id: "c_tell" } as never] };
  });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <RuleNote />
    </GameProvider>,
  );
  await waitFor(() => expect(screen.getByText(/^3\./)).toBeTruthy());
  const input = screen.getByLabelText("입력");
  const type = (v: string) =>
    act(async () => {
      fireEvent.change(input, { target: { value: v } });
      fireEvent.submit(input.closest("form")!);
    });
  await type("3 작성자 별사탕");
  expect((await screen.findByRole("status")).textContent).toBe("※ 알게 된 것 : 별사탕의 버릇말끝마다 용을 붙인다.");
  await type("3 진짜");
  expect(screen.queryByText(/알게 된 것 : 별사탕/)).toBeNull();
});

it("화면: 할 일만 바뀌었다는 답이 와도 적은 것이 노트에 남고, 단서가 이벤트로 늦게 와도 뜬다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    (api as unknown as { state: { connected: boolean } }).state.connected = true;
    return { ...res, state: { ...res.state, connected: true } };
  });
  const action = api.action.bind(api);
  vi.spyOn(api, "action").mockImplementation(async (a) => {
    await action(a);
    return { accepted: true, events: [{ type: "state_patch", patch: { screen: null, memo: [{ id: "m", text: "이름 적기", done: true }] } } as never] };
  });
  let tell = () => {};
  const told = new Promise<void>((r) => (tell = r));
  vi.spyOn(api, "events").mockImplementation(async function* () {
    await told;
    yield { type: "event", event_id: "tell_unlock", step: "clue", clue_id: "c_tell" } as never;
  });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <RuleNote />
    </GameProvider>,
  );
  await waitFor(() => expect(screen.getByText(/^3\./)).toBeTruthy());
  const input = screen.getByLabelText("입력");
  await act(async () => {
    fireEvent.change(input, { target: { value: "3 가짜" } });
    fireEvent.submit(input.closest("form")!);
  });
  await waitFor(() => expect(screen.getByText(/^3\..*\[가짜\]/)).toBeTruthy());
  (api as unknown as { state: { clues: unknown[] } }).state.clues = [{ id: "c_tell", name: "별사탕의 버릇", description: "" }];
  tell();
  expect(await screen.findByText("※ 알게 된 것 : 별사탕의 버릇")).toBeTruthy();
});
