import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { App } from "../App";

afterEach(cleanup);

it("타이틀: 로고가 나오고, 첫 키는 소리만 켜고, 엔터로 접속 화면(회원정보 확인)으로 간다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const spy = vi.spyOn(api, "createSession");
  render(<App api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }} title />);
  expect(screen.getByAltText("HGXWCH").getAttribute("src")).toBe("/assets/logo/title_logo.png");
  expect(document.querySelector(".title-sticker")?.getAttribute("src")).toBe("/assets/logo/sticker16_sheet.png");
  expect(document.body.textContent).toContain("아무 키나 누르십시오");

  fireEvent.keyDown(window, { key: "Enter" });
  expect(document.body.textContent).toContain("엔터를 누르면 접속합니다");
  expect(spy).not.toHaveBeenCalled(); // 타이틀에서는 세션을 만들지 않는다

  // 누르고 있는 엔터는 접속하지 않는다
  fireEvent.keyDown(window, { key: "Enter", repeat: true });
  expect(document.querySelector("[data-screen=title]")).not.toBeNull();

  fireEvent.keyDown(window, { key: "a" });
  expect(document.querySelector("[data-screen=title]")).not.toBeNull();

  await act(async () => {
    fireEvent.keyDown(window, { key: "Enter" });
  });
  expect(spy).toHaveBeenCalledTimes(1);
  expect(document.querySelector("[data-screen=title]")).toBeNull();
});

it("title을 넘기지 않으면 바로 게임을 시작한다 (테스트·기존 흐름)", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await act(async () => {
    render(<App api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }} />);
  });
  expect(document.querySelector("[data-screen=title]")).toBeNull();
});
