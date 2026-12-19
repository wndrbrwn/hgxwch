import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { RuleNote } from "./RuleNote";
import { applyNoteCommand, diffLetters } from "./ruleNote";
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
