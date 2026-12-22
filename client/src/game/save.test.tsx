import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { ApiError } from "../api/client";
import { MockApiClient } from "../api/mock/server";
import { App } from "../App";
import type { SessionState } from "../api/types";
import { loadSave, parseSave, saveLabel, writeSave } from "./save";

class SaveApi extends MockApiClient {
  resumed: string | null = null;
  gone = false;
  credentials() {
    return { id: "s1", token: "t1" };
  }
  async resume(id: string): Promise<SessionState> {
    if (this.gone) throw new ApiError(404, null);
    this.resumed = id;
    await super.createSession({ difficulty: "normal", record_input: true });
    return { ...(await this.getState()), screen: "club", handle: "철수", connected: true };
  }
}
const start = async (api: MockApiClient, key: string, code = key) => {
  render(<App api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }} title />);
  fireEvent.keyDown(window, { key: " " });
  await act(async () => void fireEvent.keyDown(window, { key, code }));
};

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it("깨진 저장은 없는 것으로 본다", () => {
  expect(parseSave("{")).toBeNull();
  expect(parseSave('{"id":"a"}')).toBeNull();
  expect(saveLabel({ id: "a", token: "b", handle: "철수", clock: "1999-12-29T01:14:00" })).toBe("철수  12월 29일 01:14");
});

it("저장이 있으면 엔터로 지난 세션에 이어서 접속하고, N이면 처음부터 시작한다", async () => {
  writeSave({ id: "s1", token: "t1", handle: "철수", clock: "1999-12-29T01:14:00" });
  const api = new SaveApi({ delayMs: 0, random: () => 0 });
  await start(api, "Enter");
  expect(api.resumed).toBe("s1");
  expect(document.querySelector("[data-screen=club]")).not.toBeNull();
  cleanup();
  const again = new SaveApi({ delayMs: 0, random: () => 0 });
  await start(again, "n", "KeyN");
  expect(again.resumed).toBeNull();
  expect(document.querySelector("[data-screen=member_check]")).not.toBeNull();
});

it("서버에 없는 세션이면 저장을 지우고 처음부터 시작한다", async () => {
  writeSave({ id: "s1", token: "t1", handle: "철수", clock: "" });
  const api = new SaveApi({ delayMs: 0, random: () => 0 });
  api.gone = true;
  await start(api, "Enter");
  expect(document.querySelector("[data-screen=member_check]")).not.toBeNull();
  expect(loadSave()).toBeNull();
});
