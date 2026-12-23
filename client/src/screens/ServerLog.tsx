// 누리넷 서버 로그 뷰어 (3막부터). 달 목록과 접속 기록 수만 보여 준다.
// 목록은 서버가 준 그대로 그린다. 빠진 달을 채우거나 이유를 붙이지 않는다.
import { isExit } from "../text/commands";
import { useEffect, useState } from "react";
import type { ServerLogView } from "../api/types";
import { useGame } from "../game/GameProvider";
import { parseBbsInput } from "./Bbs";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

const MONTH = /^(\d{4})-(\d{2})$/;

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
  const yy = /^(\d{2})\/(\d{2})$/.exec(t);
  if (yy) return `${Number(yy[1]) >= 50 ? "19" : "20"}${yy[1]}-${yy[2]}`;
  return null;
}

export function ServerLog({ onExit }: { onExit: () => void }) {
  const { act } = useGame();
  const [view, setView] = useState<ServerLogView | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void act({ type: "view_server_logs" }).then((res) => {
      if (!live) return;
      if (res?.accepted && res.server_log) setView(res.server_log);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [act]);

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
    const c = parseBbsInput(t);
    if (c?.kind === "page") {
      const next = yearIdx + c.delta;
      if (next < 0 || next >= years.length) setNote(c.delta > 0 ? "마지막 쪽입니다." : "첫 쪽입니다.");
      else setYearIdx(next);
      return;
    }
    const month = toMonth(
      t,
      months.map((m) => m.month),
    );
    if (!month) return;
    const y = years.indexOf(month.slice(0, 4));
    if (y >= 0) setYearIdx(y);
    void act({ type: "view_server_logs", month }).then((res) => {
      if (res?.accepted && res.server_log) setView(res.server_log);
    });
  };

  return (
    <div>
      <div className="hi">누리넷 서버 로그</div>
      {failed && <div className="sys">접근할 수 없습니다.</div>}
      {!view && !failed && <div className="dim">불러오는 중...</div>}
      {months.map((m, i) => m.month.startsWith(year ?? "") && (
        <div key={m.month} className={m.month === opened ? "hi" : undefined}>
          <Pick block input={String(i + 1)} onPick={submit}>
            {`${String(i + 1).padStart(2, " ")}. ${monthLabel(m.month)}  접속 기록 ${m.connections}건`}
          </Pick>
        </div>
      ))}
      {opened && (
        <div className="sys">
          {`[${monthLabel(opened)}] `}
          {openedCount ? `접속 기록 ${openedCount}건` : "기록이 없습니다."}
        </div>
      )}
      {note && <div className="sys">{note}</div>}
      <div className="dim">
        {years.length > 1 && `[${(year ?? "").slice(2)}년 ${years.indexOf(year ?? "") + 1}/${years.length}쪽]  `}
        {years.length > 1 && (
          <>
            <Pick input="다음" onPick={submit}>
              다음
            </Pick>
            {" / "}
            <Pick input="이전" onPick={submit}>
              이전
            </Pick>
            {" / "}
          </>
        )}
        {"번호 또는 년-월(예: 1999-12) : 열기 / "}
        <Pick input="0" onPick={submit}>
          0 : 이전 화면
        </Pick>
      </div>
      <Prompt onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}
