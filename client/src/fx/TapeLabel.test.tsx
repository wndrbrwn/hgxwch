import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACT_TITLES } from "../text/tape";
import { TapeLabel, tapeLabelText } from "./TapeLabel";

describe("막 전환 테이프 라벨", () => {
  it("막 제목은 content/acts의 title과 같다", () => {
    for (const [act, title] of Object.entries(ACT_TITLES)) {
      const yaml = readFileSync(join(__dirname, `../../../content/acts/act${act}.yaml`), "utf8");
      expect(yaml).toMatch(new RegExp(`^title: ${title}$`, "m"));
    }
  });

  it("'1막 – 평범한 밤' 형식이고, 없는 막은 그리지 않는다", () => {
    expect(tapeLabelText(1)).toBe("1막 – 평범한 밤");
    expect(tapeLabelText(9)).toBeNull();
    const { container } = render(<TapeLabel act={9} />);
    expect(container.textContent).toBe("");
    render(<TapeLabel act={2} />);
    expect(screen.getByRole("img", { name: "테이프 라벨 2막 – 사람이 쓴 규칙" })).toBeTruthy();
  });
});

it("손글씨 라벨 그림을 쓰고, 그림이 없으면 글자로 대신한다", () => {
  const { container } = render(<TapeLabel act={3} />);
  const img = container.querySelector("img")!;
  expect(img.getAttribute("src")).toBe("/assets/hand/tape_act3.png");
  fireEvent.error(img);
  expect(container.textContent).toContain("3막 – 퍼져나감");
});
