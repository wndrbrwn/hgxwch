import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isShot } from "./Offline";
import { BAD_SCENE, Finale, FINALE_SHOTS, finaleLines, lineMs, shotFor } from "./Finale";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("서버 장면을 줄로 바꾼다. 독백은 나누고 모르는 단계는 건너뛴다", () => {
  expect(
    finaleLines([
      { step: "chat", handle: "은하수", line: "같이 가자." },
      { step: "monologue", lines: ["하나.", "둘."] },
      { step: "clue", clue_id: "x" },
    ]),
  ).toEqual([
    { kind: "say", text: "같이 가자.", who: "은하수" },
    { kind: "thought", text: "하나." },
    { kind: "thought", text: "둘." },
  ]);
});

it("컷 수는 content의 엔딩 장면 줄 수와 같고, 컷은 모두 있다", () => {
  const yaml = readFileSync(join(__dirname, "../../../content/acts/act4.yaml"), "utf8");
  expect(FINALE_SHOTS.bad).toHaveLength(BAD_SCENE.length);
  for (const [id, shots] of Object.entries(FINALE_SHOTS)) {
    for (const s of shots) expect(s === "dark" || s === "tape" || isShot(s), s).toBe(true);
    if (id === "bad") continue; // 접속이 끊기며 오는 엔딩이라 content에 장면이 없다
    const block = new RegExp(`- id: ${id}\\n[\\s\\S]*?      scene:\\n([\\s\\S]*?)      epilogue_2007`).exec(yaml)![1]!;
    expect([id, block.split("\n").filter((l) => l.startsWith("        - ")).length]).toEqual([id, shots.length]);
    for (const s of shots) expect(s === "dark" || s === "tape" || isShot(s), s).toBe(true);
  }
  // 은하수가 "응."이라고만 하고 나가는 두 줄이 앞에 붙은 B
  expect(shotFor("B", 0, 9)).toBe("eunhasu_hands");
  expect(shotFor("B", 2, 9)).toBe("dark");
});

it("읽을 만큼 머문 뒤 넘어가고, 키로도 넘어가며, 끝나면 알린다", () => {
  vi.useFakeTimers();
  const done = vi.fn();
  const lines = finaleLines([{ step: "narration", text: "전화가 끊긴다." }, { step: "narration", text: "은하수가 수첩을 편다." }]);
  render(<Finale ending="D" lines={lines} fx={0} onDone={done} />);
  expect(screen.getByRole("log").textContent).toBe("전화가 끊긴다.");
  act(() => void vi.advanceTimersByTime(lineMs("전화가 끊긴다.") - 10));
  expect(screen.getByRole("log").textContent).toBe("전화가 끊긴다.");
  act(() => void vi.advanceTimersByTime(20));
  expect(screen.getByRole("log").textContent).toBe("은하수가 수첩을 편다.");
  fireEvent.keyDown(window, { key: "Enter", repeat: true });
  expect(done).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: " " });
  expect(done).toHaveBeenCalled();
});

it("상담 안내가 떠 있는 동안에는 장면이 시작되지 않고 키로도 넘어가지 않는다", () => {
  vi.useFakeTimers();
  const done = vi.fn();
  const lines = finaleLines([{ step: "narration", text: "전화가 끊긴다." }]);
  const { rerender } = render(<Finale held ending="D" lines={lines} fx={0} onDone={done} />);
  act(() => void vi.advanceTimersByTime(60_000));
  fireEvent.keyDown(window, { key: " " });
  expect(screen.queryByRole("log")).toBeNull();
  expect(done).not.toHaveBeenCalled();
  rerender(<Finale ending="D" lines={lines} fx={0} onDone={done} />);
  expect(screen.getByRole("log").textContent).toBe("전화가 끊긴다.");
});
