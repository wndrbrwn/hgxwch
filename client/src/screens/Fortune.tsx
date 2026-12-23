// 메인 메뉴의 오늘의 운세. 띠를 고르면 한 줄이 나온다.
import * as T from "../text/fortune";
import { isExit } from "../text/commands";
import { NO_SUCH_NUMBER } from "../text/lists";
import { useState } from "react";
import { extraFor, fortuneNo, loadPicks, savePicks } from "../game/fortune";
import { useGame } from "../game/GameProvider";
import { loadBook, nightNo } from "../game/omokGame";
import { boxLines } from "./Menu";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

const HALF = T.SIGNS.length / 2;
const LAST_NIGHT = 5;

export function Fortune({ onClose }: { onClose(): void }) {
  const s = useGame().state.session;
  const id = s?.session_id ?? "";
  const night = nightNo(s?.night);
  const [picks, setPicks] = useState(() => loadPicks(id));
  const [sign, setSign] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const choose = (t: string) => {
    if (isExit(t)) return onClose();
    const n = /^\d{1,2}$/.test(t) ? Number(t) : 0;
    if (n < 1 || n > T.SIGNS.length) return setNote(NO_SUCH_NUMBER);
    setNote(null);
    setSign(n - 1);
    if (picks[night] !== undefined) return;
    const next = { ...picks, [night]: n - 1 };
    setPicks(next);
    savePicks(id, next);
  };
  const rows = Array.from({ length: HALF }, (_, i) => T.signRow({ no: i + 1, sign: T.SIGNS[i]! }, { no: i + 1 + HALF, sign: T.SIGNS[i + HALF]! }));
  const lines = boxLines(T.TITLE, [...rows, T.BACK]);
  return (
    <div>
      {lines.map((l, i) => {
        const row = i - 3;
        if (row === HALF) return <Pick key={i} block input="0" onPick={choose}>{l}</Pick>;
        if (row < 0 || row > HALF) return <div key={i}>{l}</div>;
        // 한 줄에 두 띠. 오른쪽 띠가 시작하는 곳에서 나눈다
        const cut = l.indexOf(`${row + 1 + HALF}. `);
        return (
          <div key={i}>
            <Pick input={String(row + 1)} onPick={choose}>{l.slice(0, cut)}</Pick>
            <Pick input={String(row + 1 + HALF)} onPick={choose}>{l.slice(cut)}</Pick>
          </div>
        );
      })}
      <div> </div>
      {sign !== null && (
        <div data-testid="fortune">
          <div className="hi">{T.head(T.SIGNS[sign]!)}</div>
          {reading(sign).map((l, i) => (
            <div key={i}>{l}</div>
          ))}
          <div> </div>
        </div>
      )}
      <div className="dim">{T.FOOT}</div>
      {note && <div className="sys">{note}</div>}
      <Prompt label={T.ASK} maxLength={10} onSubmit={choose} onBack={onClose} />
    </div>
  );

  function reading(at: number): string[] {
    const mine = picks[night] === at;
    if (night === LAST_NIGHT) {
      const first = picks[1];
      return mine && first !== undefined ? [T.SEEN, T.FORTUNES[fortuneNo(first, 1)]!] : [T.NEXT_YEAR];
    }
    const extra = mine ? extraFor(picks, at, night, !!loadBook(id).game) : null;
    const more = extra?.kind === "other" ? T.otherYesterday(T.SIGNS[extra.sign]!) : extra ? T.UNFINISHED : null;
    return [T.FORTUNES[fortuneNo(at, night)]!, ...(more ? [more] : [])];
  }
}
