// 박스 문자 메뉴와 번호 입력.
import type { Screen } from "../api/types";
import { useGame } from "../game/GameProvider";
import { Prompt } from "./Prompt";

export interface MenuItem {
  key: string;
  label: string;
  to?: Screen;
  /** 화면 이동 대신 실행할 일 (환경 설정 열기 등) */
  run?: () => void;
}

const WIDTH = 40;

/** 한글은 두 칸으로 센다 (고정폭 통신 화면 기준) */
export function cells(s: string): number {
  let n = 0;
  for (const ch of s) n += /[\u1100-\u11ff\u3000-\u303f\u3130-\u318f\uac00-\ud7a3\uff00-\uffef]/.test(ch) ? 2 : 1;
  return n;
}

const pad = (s: string, w: number) => s + " ".repeat(Math.max(0, w - cells(s)));

export function boxLines(title: string, rows: string[]): string[] {
  return [
    "┌" + "─".repeat(WIDTH) + "┐",
    "│" + pad(" " + title, WIDTH) + "│",
    "├" + "─".repeat(WIDTH) + "┤",
    ...rows.map((r) => "│" + pad(" " + r, WIDTH) + "│"),
    "└" + "─".repeat(WIDTH) + "┘",
  ];
}

export function Menu(props: { title: string; items: MenuItem[]; header?: string[] }) {
  const { move } = useGame();
  const rows = props.items.map((i) => `${i.key}. ${i.label}`);
  return (
    <div>
      {props.header?.map((h, i) => (
        <div key={i} className="dim">
          {h}
        </div>
      ))}
      <div>{boxLines(props.title, rows).join("\n")}</div>
      <div> </div>
      <Prompt
        label="선택 > "
        maxLength={10}
        onSubmit={(t) => {
          const hit = props.items.find((i) => i.key === t);
          if (hit?.run) hit.run();
          else if (hit?.to) void move(hit.to);
        }}
      />
    </div>
  );
}
