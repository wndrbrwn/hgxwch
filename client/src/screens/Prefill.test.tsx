import { act, cleanup, render, screen } from "@testing-library/react";
import { Prompt, PREFILL_SLOW_MS } from "./Prompt";

afterEach(cleanup);

it("input_prefill은 입력창에 한 자씩 스스로 쳐지고 보내지 않는다", () => {
  vi.useFakeTimers();
  const onSubmit = vi.fn();
  const { rerender } = render(<Prompt onSubmit={onSubmit} prefill={null} fx={1} />);
  rerender(<Prompt onSubmit={onSubmit} prefill={{ text: "미안해", slow: true, n: 1 }} fx={1} />);
  const input = screen.getByLabelText("입력") as HTMLInputElement;
  act(() => void vi.advanceTimersByTime(PREFILL_SLOW_MS));
  expect(input.value).toBe("미");
  act(() => void vi.advanceTimersByTime(PREFILL_SLOW_MS * 5));
  expect(input.value).toBe("미안해");
  expect(onSubmit).not.toHaveBeenCalled();
  vi.useRealTimers();
});

it("효과를 끄면 한 번에 채운다", () => {
  render(<Prompt onSubmit={() => {}} prefill={{ text: "미안해", slow: true, n: 1 }} fx={0} />);
  expect((screen.getByLabelText("입력") as HTMLInputElement).value).toBe("미안해");
});
