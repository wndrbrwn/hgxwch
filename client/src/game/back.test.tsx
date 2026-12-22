import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Monitor } from "../fx/Monitor";
import { Prompt } from "../screens/Prompt";

afterEach(cleanup);

const frame = (prompt: React.ReactNode) => (
  <Monitor screen="club" clock={null} intensity={0}>
    {prompt}
  </Monitor>
);

describe("뒤로 가기 (상태 막대 버튼·Esc)", () => {
  it("뒤로 갈 곳이 있는 화면은 막대에 [뒤로]가 보이고, 버튼과 Esc가 같은 일을 한다", () => {
    const onBack = vi.fn();
    const onSubmit = vi.fn();
    render(frame(<Prompt onSubmit={onSubmit} onBack={onBack} />));
    fireEvent.click(screen.getByRole("button", { name: "뒤로" }));
    fireEvent.keyDown(screen.getByLabelText("입력"), { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(2);
    expect(onSubmit).not.toHaveBeenCalled(); // 0을 대화로 보내지 않는다
  });

  it("이름 입력처럼 뒤로 갈 곳이 없으면 버튼이 없고 Esc도 아무 일 없다", () => {
    const onSubmit = vi.fn();
    render(frame(<Prompt onSubmit={onSubmit} />));
    expect(screen.queryByRole("button", { name: "뒤로" })).toBeNull();
    fireEvent.keyDown(screen.getByLabelText("입력"), { key: "Escape" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("화면이 바뀌면 이전 화면의 뒤로 가기는 거둔다", () => {
    const first = vi.fn();
    const { rerender } = render(frame(<Prompt key="a" onSubmit={() => {}} onBack={first} />));
    act(() => rerender(frame(<Prompt key="b" onSubmit={() => {}} />)));
    expect(screen.queryByRole("button", { name: "뒤로" })).toBeNull();
    fireEvent.keyDown(screen.getByLabelText("입력"), { key: "Escape" });
    expect(first).not.toHaveBeenCalled();
  });
});
