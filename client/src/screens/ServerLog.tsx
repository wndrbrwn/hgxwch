// 누리넷 서버 로그 뷰어 (3막부터). 달 목록과 접속 기록 수만 보여 준다.
// 목록은 서버가 준 그대로 그린다. 빠진 달을 채우거나 이유를 붙이지 않는다.
import * as T from "../text/lists";
import { isExit } from "../text/commands";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ServerLogView } from "../api/types";
import { useGame } from "../game/GameProvider";
import { parseBbsInput } from "./Bbs";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** "1997-12" → "97/12" (당시 로그 표기) */
export function monthLabel(m: string): string {
  const g = MONTH.exec(m);
  return g ? `${g[1]!.slice(2)}/${g[2]}` : m;
}

/** 입력을 열 달로 바꾼다. 번호(목록 순서) 또는 YYYY-MM, YY/MM */
export function toMonth(input: string, months: string[]): string | null {
  const t = input.trim();
  if (/^\d{1,3}$/.test(t)) return months[Number(t) - 1] ?? null;
  if (MONTH.test(t)) return t;
  const yy = /^(\d{2})\/(0[1-9]|1[0-2])$/.exec(t);
  if (yy) return `${Number(yy[1]) >= 50 ? "19" : "20"}${yy[1]}-${yy[2]}`;
  return null;
}

export function ServerLog({ onExit }: { onExit: () => void }) {
  const { act } = useGame();
  const [view, setView] = useState<ServerLogView | null>(null);
  const [failed, setFailed] = useState(false);

  const live = useRef(true);
  const load = useCallback(() => {
    void act({ type: "view_server_logs" }).then((res) => {
      if (!live.current) return;
      if (res?.accepted && res.server_log) setView(res.server_log);
      else if (res) setFailed(true); // 닿지 않은 것은 입력줄 위에 알린다
    });
  }, [act]);
  useEffect(() => {
    live.current = true;
    load();
    return () => {
      live.current = false;
    };
  }, [load]);

  const months = view?.months ?? [];
  const opened = view?.opened ?? null;
  // 한 쪽에 한 해씩 (서른 줄 넘게 한 번에 내리면 화면을 넘친다). 번호는 전체 목록 순서 그대로
  const years = [...new Set(months.map((m) => m.month.slice(0, 4)))];
  const [yearIdx, setYearIdx] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const year = years[Math.min(yearIdx, Math.max(0, years.length - 1))];
  const openedCount = opened ? months.find((m) => m.month === opened)?.connections ?? 0 : null;

  const submit = (t: string) => {
    if (isExit(t)) return onExit();
    setNote(null);
    if (!view && !failed) return load(); // 목록을 아직 못 받았으면 무엇을 쳐도 다시 부른다
    const c = parseBbsInput(t);
    if (c?.kind === "page") {
      const next = yearIdx + c.delta;
      if (next < 0 || next >= years.length) setNote(c.delta > 0 ? T.LAST_PAGE : T.FIRST_PAGE);
      else setYearIdx(next);
      return;
    }
    const month = toMonth(
      t,
      months.map((m) => m.month),
    );
    if (!month) return setNote(T.NO_SUCH_NUMBER);
    const y = years.indexOf(month.slice(0, 4));
    if (y >= 0) setYearIdx(y);
    void act({ type: "view_server_logs", month }).then((res) => {
      if (res?.accepted && res.server_log) setView(res.server_log);
    });
  };

  return (
    <div>
      <div className="hi">{T.SERVER_LOG_TITLE}</div>
      {failed && <div className="sys">{T.NO_ACCESS}</div>}
      {!view && !failed && <div className="dim">{T.LOADING}</div>}
      {months.map((m, i) => m.month.startsWith(year ?? "") && (
        <div key={m.month} className={m.month === opened ? "hi" : undefined}>
          <Pick block input={String(i + 1)} onPick={submit}>
            {T.monthRow(String(i + 1).padStart(2, " "), monthLabel(m.month), m.connections)}
          </Pick>
        </div>
      ))}
      {opened && (
        <div className="sys">
          {`[${monthLabel(opened)}] `}
          {T.connections(openedCount ?? 0)}
        </div>
      )}
      {note && <div className="sys">{note}</div>}
      <div className="dim">
        {years.length > 1 && T.yearOf((year ?? "").slice(2), years.indexOf(year ?? "") + 1, years.length)}
        {years.length > 1 && (
          <>
            <Pick input={T.NEXT} onPick={submit}>
              {T.NEXT}
            </Pick>
            {" / "}
            <Pick input={T.PREV} onPick={submit}>
              {T.PREV}
            </Pick>
            {" / "}
          </>
        )}
        {T.MONTH_HINT}
        <Pick input="0" onPick={submit}>
          {T.BACK_HINT}
        </Pick>
      </div>
      <Prompt onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}
