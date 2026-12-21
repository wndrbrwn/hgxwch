import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { Archive } from "./Archive";
import { noiseLine, TAPE_STEPS, VoicemailTape } from "./VoicemailTape";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("잡음 줄은 길이가 같고 같은 단계면 같은 모양이다", () => {
  expect(noiseLine(3)).toBe(noiseLine(3));
  expect(noiseLine(3)).not.toBe(noiseLine(4));
  for (let n = 0; n <= TAPE_STEPS; n++) expect(noiseLine(n)).toMatch(/^[░▒▓]{16}$/);
});

it("재생은 카운터가 올라가고 끝나면 안내가 나온다, 거꾸로는 내려간다", () => {
  vi.useFakeTimers();
  const { container, rerender } = render(<VoicemailTape mode="play" run={1} fx={1} />);
  expect(container.textContent).toContain("▶ 00:00");
  act(() => vi.advanceTimersByTime(250 * 3));
  expect(container.textContent).toContain("00:03");
  act(() => vi.advanceTimersByTime(250 * TAPE_STEPS));
  expect(container.textContent).toContain("메시지가 끝났습니다.");
  rerender(<VoicemailTape mode="reverse_play" run={2} fx={1} />);
  expect(container.textContent).toContain(`◀◀ 00:${TAPE_STEPS}`);
  expect(container.textContent).not.toContain("메시지가 끝났습니다.");
});

it("화면 효과를 끄면 움직이지 않고 바로 끝 상태다", () => {
  const { container } = render(<VoicemailTape mode="play" run={1} fx={0} />);
  expect(container.textContent).toContain("메시지가 끝났습니다.");
});

it("자료실 런던.wav는 음성사서함 안내로 보이고 재생하면 테이프 줄이 나온다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: true });
  const { container } = render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Archive />
    </GameProvider>,
  );
  const type = async (text: string) => {
    const input = screen.getByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: text } });
      fireEvent.submit(input.closest("form")!);
    });
  };
  await type("1");
  expect(container.textContent).toContain("저장된 메시지 1건");
  expect(container.textContent).toContain("3번 : 거꾸로");
  await type("3");
  expect(container.querySelector(".vm-tape")?.textContent).toContain("◀◀");
  await type("0");
  expect(container.querySelector(".vm-tape")).toBeNull();
  await type("2"); // 사진: 사서함 안내 없음
  expect(container.textContent).not.toContain("음성사서함");
});
