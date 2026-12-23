import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { MOCK_HOMEPAGE } from "../api/mock/data";
import { GameProvider } from "../game/GameProvider";
import { Homepage } from "./Homepage";

afterEach(cleanup);

it("홈페이지에서 번호로 페이지 10개를 돌아보고, 잠긴 쪽은 막힌다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: true });
  const { container } = render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Homepage />
    </GameProvider>,
  );
  const type = async (text: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: text } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  const body = () => container.querySelector(".hp-body")?.textContent ?? "";
  await waitFor(() => expect(body()).toContain("최근 업데이트 12/21"));
  expect(Object.keys(MOCK_HOMEPAGE).filter((k) => k !== "hp_secret")).toHaveLength(11);
  await type("99"); // 없는 링크 번호
  expect(screen.getByText("없는 번호입니다.")).toBeTruthy();

  // 처음 페이지의 링크 9개를 번호로 열고, 각 페이지의 첫 링크(처음으로)로 돌아온다
  for (let n = 1; n <= 9; n++) {
    await type(String(n));
    await waitFor(() => expect(body()).not.toContain("최근 업데이트"));
    await type("1");
    await waitFor(() => expect(body()).toContain("최근 업데이트 12/21"));
  }
  // 방명록은 두 쪽이다
  await type("3");
  await waitFor(() => expect(body()).toContain("방명록 (1/2)"));
  await type("2");
  await waitFor(() => expect(body()).toContain("방명록 (2/2)"));
  await type("1");
  await waitFor(() => expect(body()).toContain("최근 업데이트 12/21"));
  // 링크 페이지의 ??? 는 잠겨 있다
  await type("6");
  await waitFor(() => expect(body()).toContain("???"));
  await type("4");
  await waitFor(() => expect(body()).toContain("잠긴 페이지입니다."));
  // 틀린 비밀번호는 아무 일도 없고, 맞으면 열린다 (판정은 서버/mock)
  await type("0000");
  await waitFor(() => expect(body()).toContain("비밀번호가 맞지 않습니다."));
  await type("1004");
  await waitFor(() => expect(body()).toContain("일곱 집을 찾아갔다"));
});

it("뒤로 버튼은 이전 페이지로, 처음 페이지에서는 홈페이지를 나간다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: true });
  const move = vi.spyOn(api, "action");
  const { container } = render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Homepage />
    </GameProvider>,
  );
  const body = () => container.querySelector(".hp-body")?.textContent ?? "";
  const input = () => screen.getByLabelText("입력");
  await waitFor(() => expect(body()).toContain("최근 업데이트 12/21"));
  await act(async () => {
    fireEvent.change(input(), { target: { value: "3" } });
    fireEvent.submit(input().closest("form")!);
  });
  await waitFor(() => expect(body()).toContain("방명록 (1/2)"));
  await act(async () => {
    fireEvent.change(input(), { target: { value: "2" } });
    fireEvent.submit(input().closest("form")!);
  });
  await waitFor(() => expect(body()).toContain("방명록 (2/2)"));
  await act(async () => screen.getByRole("button", { name: "◀ 뒤로" }).click());
  await waitFor(() => expect(body()).toContain("방명록 (1/2)"));
  await act(async () => screen.getByRole("button", { name: "◀ 뒤로" }).click());
  await waitFor(() => expect(body()).toContain("최근 업데이트 12/21"));
  expect(move).not.toHaveBeenCalledWith({ type: "move", screen: "main_menu" });
  await act(async () => screen.getByRole("button", { name: "◀ 뒤로" }).click());
  expect(move).toHaveBeenCalledWith({ type: "move", screen: "main_menu" });
});

it("비밀번호 답이 늦게 와도 그사이 옮긴 쪽을 덮지 않는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: true });
  const { container } = render(<GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}><Homepage /></GameProvider>);
  const type = async (text: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: text } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  const body = () => container.querySelector(".hp-body")?.textContent ?? "";
  await waitFor(() => expect(body()).toContain("최근 업데이트"));
  await type("6");
  await waitFor(() => expect(body()).toContain("???"));
  await type("4");
  await waitFor(() => expect(body()).toContain("잠긴 페이지입니다."));
  let answer!: (r: { accepted: boolean; events: [] }) => void;
  vi.spyOn(api, "action").mockReturnValue(new Promise((ok) => (answer = ok)) as never);
  await type("0000");
  await type("/뒤로");
  await waitFor(() => expect(body()).toContain("최근 업데이트"));
  await act(async () => answer({ accepted: false, events: [] }));
  expect(body()).toContain("최근 업데이트");
});

it("방명록에 글을 남긴다. 하룻밤에 하나이고, 쓰다가 뒤로 가면 그만둔다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: true });
  const sent = vi.spyOn(api, "action");
  const { container } = render(<GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}><Homepage /></GameProvider>);
  const type = async (text: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: text } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  const body = () => container.querySelector(".hp-body")?.textContent ?? "";
  await waitFor(() => expect(body()).toContain("최근 업데이트"));
  await type("글쓰기"); // 방명록이 아닌 쪽에서는 모르는 말이다
  expect(screen.getByText("없는 번호입니다.")).toBeTruthy();
  await type("3");
  await waitFor(() => expect(body()).toContain("방명록 (1/2)"));
  await act(async () => screen.getByText("글쓰기 : 방명록에 남기기").click());
  await act(async () => screen.getByRole("button", { name: "◀ 뒤로" }).click());
  expect(body()).toContain("방명록 (1/2)");
  await type("글쓰기");
  await type("<b>잘 보고</b> 갑니다");
  expect(sent).toHaveBeenCalledWith({ type: "sign_guestbook", text: "<b>잘 보고</b> 갑니다" });
  await waitFor(() => expect(body()).toContain("<b>잘 보고</b> 갑니다"));
  expect(screen.getByText("글이 등록되었습니다.")).toBeTruthy();
  await type("글쓰기");
  await type("하나 더");
  await waitFor(() => expect(screen.getByText(/^등록되지 않았습니다/)).toBeTruthy());
  expect(body()).not.toContain("하나 더");
});
