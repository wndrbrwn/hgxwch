// 박스 문자 메뉴와 번호 입력.
import type { Screen } from "../api/types";
import { useGame } from "../game/GameProvider";
import { Pick } from "./Pick";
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

/** 박스 메뉴를 줄마다 그린다. 항목 줄은 눌러서 고를 수 있다 (input은 그 줄을 고를 때 칠 글자). */
export function BoxMenu(props: { title: string; rows: { input: string; text: string }[]; onPick(input: string): void }) {
  const lines = boxLines(
    props.title,
    props.rows.map((r) => r.text),
  );
  // 위 3줄은 틀과 제목, 마지막 줄은 틀
  return (
    <>
      {lines.map((l, i) => {
        const row = i >= 3 && i < lines.length - 1 ? props.rows[i - 3] : undefined;
        return row ? (
          <Pick key={i} block input={row.input} onPick={props.onPick}>
            {l}
          </Pick>
        ) : (
          <div key={i}>{l}</div>
        );
      })}
    </>
  );
}

export function Menu(props: { title: string; items: MenuItem[]; header?: string[] }) {
  const { move } = useGame();
  const choose = (t: string) => {
    const hit = props.items.find((i) => i.key === t);
    if (hit?.run) hit.run();
    else if (hit?.to) void move(hit.to);
  };
  return (
    <div>
      {props.header?.map((h, i) => (
        <div key={i} className="dim">
          {h}
        </div>
      ))}
      <BoxMenu title={props.title} rows={props.items.map((i) => ({ input: i.key, text: `${i.key}. ${i.label}` }))} onPick={choose} />
      <div> </div>
      <Prompt
        label="선택 > "
        maxLength={10}
        onSubmit={choose}
        // 뒤로는 화면 이동인 0번만. 메인 메뉴의 "0. 접속 종료"처럼 밤을 끝내는 일은 Esc로 하지 않는다
        onBack={props.items.some((i) => i.key === "0" && i.to) ? () => choose("0") : undefined}
      />
    </div>
  );
}
