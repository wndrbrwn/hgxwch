// 마우스로 고를 수 있는 글줄. 누르면 그 줄의 입력을 친 것과 똑같이 처리한다.
// 입력창 포커스는 빼앗지 않는다 (mousedown 기본 동작을 막는다). 키보드 입력은 그대로 된다.
import type { ReactNode } from "react";

export function Pick(props: { input: string; onPick(input: string): void; children: ReactNode; block?: boolean }) {
  const Tag = props.block ? "div" : "span";
  return (
    <Tag
      className="pick"
      role="button"
      data-input={props.input}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => props.onPick(props.input)}
    >
      {props.children}
    </Tag>
  );
}
