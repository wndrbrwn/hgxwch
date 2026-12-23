import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { Bbs, listNo, parseBbsInput } from "./Bbs";

afterEach(cleanup);

describe("게시판 명령", () => {
  it("번호, 찾기, 쪽 넘기기, 나가기를 구분한다", () => {
    expect(parseBbsInput("3")).toEqual({ kind: "read", index: 3 });
    expect(parseBbsInput("찾기 런던")).toEqual({ kind: "search", q: "런던" });
    expect(parseBbsInput("찾기")).toEqual({ kind: "search", q: "" });
    expect(parseBbsInput("다음")).toEqual({ kind: "page", delta: 1 });
    expect(parseBbsInput("P")).toEqual({ kind: "page", delta: -1 });
    expect(parseBbsInput("0")).toEqual({ kind: "back" });
    expect(parseBbsInput("아무말")).toBeNull();
  });
  it("검색어는 40자로 자른다 (명세 maxLength)", () => {
    const c = parseBbsInput(`찾기 ${"가".repeat(50)}`);
    expect(c?.kind === "search" && c.q.length).toBe(40);
  });
  it("목록 번호는 쪽을 넘어 이어진다", () => {
    expect(listNo(2, 0)).toBe(11);
  });
});

async function setup() {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: false });
  render(
    <GameProvider api={api}>
      <Bbs />
    </GameProvider>,
  );
  const type = async (v: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: v } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  await act(async () => {});
  return { api, type };
}

it("목록을 보여 주고, 번호로 글을 열고, 0으로 목록에 돌아오면 읽음 표시가 된다", async () => {
  const { api, type } = await setup();
  expect(document.body.textContent).toContain("Y2K 대비 정리");
  await type("1");
  expect(document.body.textContent).toContain("정리 중임. 나중에.");
  await type("0");
  expect((await api.searchBbs("", 1)).posts[0]?.read).toBe(true);
  expect(document.body.textContent).toContain("[1/1쪽]");
});

it("찾기로 목록을 거르고, 없는 번호는 안내만 한다", async () => {
  const { type } = await setup();
  await type("찾기 크리스마스");
  expect(document.body.textContent).toContain("다들 크리스마스");
  expect(document.body.textContent).not.toContain("Y2K 대비 정리");
  await type("9");
  expect(document.body.textContent).toContain("없는 번호입니다.");
});

it("다음 쪽이 오기 전에는 앞쪽 번호와 글이 그대로 맞고, 받지 못한 쪽은 다시 받는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: false });
  const post = (n: number) => ({ id: `p${n}`, title: `글 ${n}`, handle: "0000", date: "1999-12-27", board: "자유", read: false });
  let fail!: (e: Error) => void;
  const search = vi.spyOn(api, "searchBbs").mockImplementation((_q, page) => {
    if (page === 1) return Promise.resolve({ query: "", total: 12, posts: Array.from({ length: 10 }, (_, i) => post(i + 1)) } as never);
    return new Promise((_, reject) => (fail = reject));
  });
  render(
    <GameProvider api={api}>
      <Bbs />
    </GameProvider>,
  );
  const type = async (v: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: v } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  await screen.findByText(/글 10/);
  await type("다음");
  expect(screen.getByText(/글 3 /).textContent).toMatch(/^\s*3 글 3/);
  expect(document.body.textContent).toContain("[1/2쪽]");
  await act(async () => fail(new Error("down")));
  const n = search.mock.calls.length;
  await type("다음");
  expect(search.mock.calls.length).toBe(n + 1);
  expect(search.mock.calls.at(-1)).toEqual(["", 2]);
});

it("첫 목록을 받지 못했으면 무엇을 쳐도 다시 받는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: false });
  const search = vi.spyOn(api, "searchBbs").mockRejectedValueOnce(new Error("down"));
  render(<GameProvider api={api}><Bbs /></GameProvider>);
  await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
  const input = screen.getByLabelText("입력");
  await act(async () => {
    fireEvent.change(input, { target: { value: "1" } });
    fireEvent.submit(input.closest("form")!);
  });
  await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(document.querySelectorAll(".pick[data-input='1']").length).toBe(1));
});

it("찾은 결과가 오기 전에는 제목도 옛 목록 그대로고, 못 받은 찾기 뒤의 다음은 보이는 목록을 넘긴다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: false });
  const post = (n: number) => ({ id: `p${n}`, title: `글 ${n}`, handle: "0000", date: "1999-12-27", board: "자유", read: false });
  let fail!: (e: Error) => void;
  const search = vi.spyOn(api, "searchBbs").mockImplementation((q) =>
    q
      ? new Promise((_, reject) => (fail = reject))
      : (Promise.resolve({ query: "", total: 12, posts: Array.from({ length: 10 }, (_, i) => post(i + 1)) }) as never),
  );
  render(<GameProvider api={api}><Bbs /></GameProvider>);
  await screen.findByText(/글 10/);
  const title = document.querySelector(".hi")!.textContent;
  const type = async (v: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: v } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  await type("찾기 런던");
  expect(document.querySelector(".hi")!.textContent).toBe(title);
  await act(async () => fail(new Error("down")));
  await type("다음");
  expect(search.mock.calls.at(-1)).toEqual(["", 2]);
});
