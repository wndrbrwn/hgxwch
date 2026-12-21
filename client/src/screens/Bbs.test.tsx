import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
