import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Dropped } from "./Dropped";

afterEach(cleanup);

it("화면이 깨지면 끊긴 화면을 보이고, 키를 누르면 다시 접속한다", () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  const retry = vi.fn();
  const Bad = ({ bad }: { bad: boolean }) => {
    if (bad) throw new Error("깨짐");
    return <div>멀쩡</div>;
  };
  const { rerender } = render(<Dropped onRetry={retry}><Bad bad={false} /></Dropped>);
  fireEvent.keyDown(window, { key: "a" });
  expect(retry).not.toHaveBeenCalled();
  rerender(<Dropped onRetry={retry}><Bad bad /></Dropped>);
  expect(screen.getByRole("alert").textContent).toContain("NO CARRIER");
  fireEvent.keyDown(window, { key: "a" });
  expect(retry).toHaveBeenCalledTimes(1);
  cleanup();
  render(<Dropped onRetry={retry}><Bad bad /></Dropped>);
  fireEvent.keyDown(window, { key: "a" });
  expect(retry).toHaveBeenCalledTimes(2);
  quiet.mockRestore();
});
