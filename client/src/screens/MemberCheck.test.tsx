import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { HANDLE_TAKEN, SIGNUP_FAILED } from "../text/front";
import { handleTaken } from "../game/handles";
import { MemberCheck } from "./MemberCheck";

afterEach(cleanup);

describe("handleTaken", () => {
  it("동호회 회원 대화명은 막고, 서버처럼 대소문자·★·공백·전각은 가리지 않는다", () => {
    for (const h of ["은하수", "hgxwch", " 0000 ", "별사탕★", "PC방 사장", "별 사탕", "ＨＧＸＷＣＨ", "０００0", "은\u200b하수"]) expect(handleTaken(h)).toBe(true);
    for (const h of ["철수", "은하수2", "별"]) expect(handleTaken(h)).toBe(false);
  });
});

it("회원 대화명으로 가입하려 하면 서버에 보내지 않고 다시 묻는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const action = vi.spyOn(api, "action");
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <MemberCheck />
    </GameProvider>,
  );
  const send = (t: string) => {
    const input = screen.getByLabelText("입력");
    fireEvent.change(input, { target: { value: t } });
    fireEvent.submit(input.closest("form")!);
  };
  send("김철수");
  send("은하수");
  expect(await screen.findByText(HANDLE_TAKEN)).toBeTruthy();
  expect(action).not.toHaveBeenCalled();
  send("철수");
  expect(action).toHaveBeenCalledWith({ type: "signup", real_name: "김철수", handle: "철수" });
  expect(screen.queryByText(HANDLE_TAKEN)).toBeNull();
});

it("등록하지 못하면 알리고, 뒤로 가면 본명부터 다시 적는다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  vi.spyOn(api, "action").mockResolvedValue({ accepted: false, events: [] });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <MemberCheck />
    </GameProvider>,
  );
  const send = (t: string) => {
    const input = screen.getByLabelText("입력");
    fireEvent.change(input, { target: { value: t } });
    fireEvent.submit(input.closest("form")!);
  };
  send("김철수");
  send("철수");
  expect(await screen.findByText(SIGNUP_FAILED)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /뒤로/ }));
  expect(screen.getByText("본명을 입력하십시오 >")).toBeTruthy();
  expect(document.body.textContent).not.toContain("김철수");
});
