import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { NO_SUCH_NUMBER } from "../text/lists";
import { MainMenu } from "./MainMenu";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("메인 메뉴 9번으로 환경 설정을 열고 값을 바꾸면 저장된다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(
    <GameProvider api={api}>
      <MainMenu />
    </GameProvider>,
  );
  const type = async (v: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: v } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  await type("9");
  expect(document.body.textContent).toContain("환경 설정");
  await type("3");
  expect(document.body.textContent).toContain("입력 기록 남기기   아니오");
  await type("1");
  expect(JSON.parse(localStorage.getItem("hgxwch.settings") ?? "{}")).toMatchObject({ record: false, sound: 4 });
  await type("7");
  expect(screen.getByText(NO_SUCH_NUMBER)).toBeTruthy();
  await type("2");
  expect(screen.queryByText(NO_SUCH_NUMBER)).toBeNull();
  await type("0");
  expect(document.body.textContent).toContain("누리넷 메인 메뉴");
});
