// 박스 문자 메뉴와 번호 입력. 메뉴 입력줄에서는 통신식 GO 명령도 받는다 (GO HOME → 주소 → 개인 홈페이지).
import * as T from "../text/front";
import { NO_SUCH_NUMBER } from "../text/lists";
import { useState, type ReactNode } from "react";
import type { Screen } from "../api/types";
import { toKeys } from "../game/hangul";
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

// 두 칸 글자: 한글·자모, 전각 문장부호, 그리고 글꼴에서 16px로 그려지는 기호(★☆♥※○●◆□■♪①…). 2026-12 글꼴 폭을 재서 정했다
const WIDE = /[\u1100-\u11ff\u3000-\u303f\u3130-\u318f\uac00-\ud7a3\uff00-\uffef\u203b\u2460-\u24ff\u25a0-\u25ff\u2605\u2606\u2660\u2663\u2665\u2666\u266a]/;

/** 한글과 전각 기호는 두 칸으로 센다 (고정폭 통신 화면 기준) */
export function cells(s: string): number {
  let n = 0;
  for (const ch of s) n += WIDE.test(ch) ? 2 : 1;
  return n;
}

/** 칸 수 w에 맞춰 자르거나 공백으로 채운다. 두 칸 글자가 끝에 걸리면 빼고 한 칸을 채운다 */
export function padCells(s: string, w: number): string {
  let out = "";
  let n = 0;
  for (const ch of s) {
    const c = WIDE.test(ch) ? 2 : 1;
    if (n + c > w) break;
    out += ch;
    n += c;
  }
  return out + " ".repeat(w - n);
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

/** 개인 홈페이지 주소 → 열려 있어야 하는 영역. 주소를 아는지는 서버가 준 unlocked_areas로 본다 (서버도 다시 막는다) */
export const HOME_ADDRESSES: Record<string, string> = { "~galaxy": "homepage_galaxy", galaxy: "homepage_galaxy" };

/** "go home", "GO HOME ~galaxy" → { address } (주소가 없으면 ""). GO 명령이 아니면 null */
export function parseGo(t: string): { address: string } | null {
  const m = /^go\s+home(?:\s+(\S+))?$/i.exec(toKeys(t.trim()));
  return m ? { address: (m[1] ?? "").toLowerCase() } : null;
}

export function Menu(props: { title: string; items: MenuItem[]; header?: string[]; art?: ReactNode; side?: { title: string; rows: readonly string[] } }) {
  const { move, state } = useGame();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const goHome = (address: string) => {
    setAsking(false);
    const area = HOME_ADDRESSES[address];
    if (area && state.session?.unlocked_areas.includes(area)) return void move("homepage");
    setNote(T.NO_ADDRESS);
  };
  const choose = (t: string) => {
    setNote(null);
    if (asking) return goHome(toKeys(t.trim()).toLowerCase());
    const go = parseGo(t);
    if (go) return go.address ? goHome(go.address) : setAsking(true);
    const hit = props.items.find((i) => i.key === t);
    if (hit?.run) hit.run();
    else if (hit?.to) void move(hit.to);
    else setNote(NO_SUCH_NUMBER);
  };
  return (
    <div>
      {props.art}
      {props.header?.map((h, i) => (
        <div key={i} className="dim">
          {h}
        </div>
      ))}
      <div className="menu-cols">
      <div>
      <BoxMenu title={props.title} rows={props.items.map((i) => ({ input: i.key, text: `${i.key}. ${i.label}` }))} onPick={choose} />
      </div>
      {props.side && (
        <div className="menu-side">
          <div className="hi">{props.side.title}</div>
          {props.side.rows.map((r) => (
            <div key={r}>{r}</div>
          ))}
        </div>
      )}
      </div>
      <div className="dim">{T.GO_HOME_HINT}</div>
      {note && <div className="sys">{note}</div>}
      <Prompt
        key={asking ? "addr" : "menu"}
        label={asking ? T.ADDRESS : T.CHOOSE}
        maxLength={24}
        onSubmit={choose}
        // 뒤로는 화면 이동인 0번만. 메인 메뉴의 "0. 접속 종료"처럼 밤을 끝내는 일은 Esc로 하지 않는다
        onBack={asking ? () => setAsking(false) : props.items.some((i) => i.key === "0" && i.to) ? () => choose("0") : undefined}
      />
    </div>
  );
}
