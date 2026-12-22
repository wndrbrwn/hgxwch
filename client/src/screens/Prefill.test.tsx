import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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

it("한 번 쳐진 글은 입력창이 새로 생겨도 다시 쳐지지 않는다", () => {
  vi.useFakeTimers();
  const pre = { text: "미안해", slow: true, n: 1 };
  const first = render(<Prompt onSubmit={() => {}} prefill={pre} fx={1} />);
  act(() => void vi.advanceTimersByTime(PREFILL_SLOW_MS * 5));
  first.unmount();
  render(<Prompt onSubmit={() => {}} prefill={pre} fx={1} />);
  act(() => void vi.advanceTimersByTime(PREFILL_SLOW_MS * 5));
  expect((screen.getByLabelText("입력") as HTMLInputElement).value).toBe("");
  vi.useRealTimers();
});

it("플레이어가 손을 대면 스스로 쳐지기를 멈춘다", () => {
  vi.useFakeTimers();
  render(<Prompt onSubmit={() => {}} prefill={{ text: "미안해", slow: true, n: 1 }} fx={1} />);
  const input = screen.getByLabelText("입력") as HTMLInputElement;
  act(() => void vi.advanceTimersByTime(PREFILL_SLOW_MS));
  fireEvent.change(input, { target: { value: "미쳤나" } });
  act(() => void vi.advanceTimersByTime(PREFILL_SLOW_MS * 5));
  expect(input.value).toBe("미쳤나");
  vi.useRealTimers();
});

it("↑↓로 앞서 보낸 줄을 다시 부른다. 켜지 않은 입력줄에는 남지 않는다", () => {
  const input = () => screen.getByLabelText("입력") as HTMLInputElement;
  const send = (value: string) => {
    fireEvent.change(input(), { target: { value } });
    fireEvent.submit(input().closest("form")!);
  };
  const plain = render(<Prompt onSubmit={() => {}} />);
  send("김철수");
  fireEvent.keyDown(input(), { key: "ArrowUp" });
  expect(input().value).toBe("");
  plain.unmount();
  render(<Prompt history onSubmit={() => {}} />);
  send("하나");
  send("둘");
  fireEvent.keyDown(input(), { key: "ArrowUp" });
  expect(input().value).toBe("둘");
  fireEvent.keyDown(input(), { key: "ArrowUp" });
  fireEvent.keyDown(input(), { key: "ArrowUp" });
  expect(input().value).toBe("하나");
  fireEvent.keyDown(input(), { key: "ArrowDown" });
  fireEvent.keyDown(input(), { key: "ArrowDown" });
  expect(input().value).toBe("");
});
