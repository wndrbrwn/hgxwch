// 메인 메뉴의 타자 연습. 보이는 줄을 그대로 치면 타수와 오타를 잰다. 순위표에는 회원들과 내가 있다.
import * as T from "../text/typing";
import { CHOOSE } from "../text/front";
import { NO_SUCH_NUMBER } from "../text/lists";
import { isExit } from "../text/commands";
import { useEffect, useRef, useState } from "react";
import { useGame } from "../game/GameProvider";
import { accuracyOf, compare, loadTyping, saveTyping, speedOf, strokes, type TypingRecord } from "../game/typing";
import { BoxMenu } from "./Menu";
import { Prompt } from "./Prompt";

/** 한 번에 이만큼 넘게 늘면 친 것이 아니다 (자판을 누른 횟수) */
const PASTE_KEYS = 12;

interface Done {
  typed: string;
  wrong: boolean[];
  errors: number;
  keys: number;
  ms: number;
}
interface Run {
  lines: string[];
  done: Done[];
  pasted: boolean;
}

export function Typing({ onClose, now = () => performance.now() }: { onClose(): void; now?: () => number }) {
  const { state, settings } = useGame();
  const s = state.session;
  const id = s?.session_id ?? "";
  const night = s?.night ?? "n1";
  const handle = s?.handle || T.GUEST;
  const [rec, setRec] = useState<TypingRecord>(() => loadTyping(id));
  useEffect(() => saveTyping(id, rec), [id, rec]);
  const [run, setRun] = useState<Run | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const line = useRef({ from: 0, keys: 0, pasted: false });
  const sheet = T.SHEETS[night] ?? T.SHEETS.n1!;

  if (run && run.done.length < run.lines.length) {
    const at = run.done.length;
    const target = run.lines[at]!;
    const prev = run.done[at - 1];
    const change = (t: string) => {
      const l = line.current;
      const keys = strokes(t);
      if (keys < l.keys && settings.record) setRec((r) => ({ ...r, erased: r.erased + 1 }));
      if (t && !l.from) l.from = now();
      if (keys - l.keys > PASTE_KEYS) l.pasted = true;
      l.keys = keys;
    };
    const submit = (t: string) => {
      const l = line.current;
      // 보낸 뒤 입력줄이 비는 것은 지운 것이 아니다
      line.current = { from: 0, keys: 0, pasted: false };
      if (isExit(t)) return setRun(null);
      const pasted = run.pasted || l.pasted;
      const done = [...run.done, { typed: t, ...compare(target, t), keys: strokes(t), ms: l.from ? now() - l.from : 0 }];
      setRun({ ...run, done, pasted });
      if (done.length < run.lines.length) return;
      const total = sum(done, run.lines);
      if (pasted) return setNote(T.TOO_FAST);
      if (total.accuracy < T.RANK_ACCURACY) return setNote(T.TOO_MANY_TYPOS);
      if (rec.best && rec.best.speed >= total.speed) return setNote(null);
      const day = /-(\d\d-\d\d)T/.exec(s?.game_clock ?? "")?.[1]?.replace("-", "/") ?? "";
      setRec((r) => ({ ...r, best: { ...total, at: day } }));
      setNote(T.NEW_BEST);
    };
    return (
      <div>
        <div className="hi">{T.progress(sheet.title, at + 1, run.lines.length)}</div>
        <div className="dim">{T.HINT}</div>
        <div> </div>
        {prev && (
          <>
            <div className="dim">{run.lines[at - 1]}</div>
            <Typed done={prev} />
            <div>{T.lineScore(speedOf(prev.keys, prev.ms), prev.errors)}</div>
          </>
        )}
        <div> </div>
        <div data-testid="typing-target">{target}</div>
        <Prompt key={at} label="" maxLength={80} onChange={change} onSubmit={submit} onBack={() => setRun(null)} />
      </div>
    );
  }

  const choose = (t: string) => {
    if (isExit(t)) return onClose();
    if (t !== "1") return setNote(NO_SUCH_NUMBER);
    setNote(null);
    const typist = { handle, erased: settings.record ? rec.erased : null };
    setRun({ lines: sheet.lines.map((l) => (typeof l === "string" ? l : l(typist))), done: [], pasted: false });
  };
  const total = run && sum(run.done, run.lines);
  const mine: T.Rank | null = rec.best && { handle, ...rec.best };
  const ranks = [...T.memberRanks(night), ...(mine ? [mine] : [])].sort((a, b) => b.speed - a.speed);
  return (
    <div>
      <BoxMenu title={T.TITLE} rows={[{ input: "1", text: T.sheetRow(sheet.title) }, { input: "0", text: T.BACK_ROW }]} onPick={choose} />
      {total && <div className="hi">{T.result(total.speed, total.accuracy)}</div>}
      <div> </div>
      <div className="hi">{T.RANKS}</div>
      <div className="dim">{`  ${T.RANK_HEAD}`}</div>
      {ranks.map((r, i) => (
        <div key={i} className={r === mine ? "hi" : undefined}>
          {T.rankRow(i + 1, r)}
        </div>
      ))}
      {note && <div className="sys">{note}</div>}
      <Prompt key="menu" label={CHOOSE} maxLength={10} onSubmit={choose} onBack={onClose} />
    </div>
  );
}

function sum(done: readonly Done[], lines: readonly string[]) {
  const add = (f: (d: Done) => number) => done.reduce((n, d) => n + f(d), 0);
  const letters = lines.reduce((n, l) => n + Array.from(l).length, 0);
  return { speed: speedOf(add((d) => d.keys), add((d) => d.ms)), accuracy: accuracyOf(letters, add((d) => d.errors)) };
}

/** 친 줄. 틀린 글자만 색이 다르다 */
function Typed({ done }: { done: Done }) {
  return (
    <div>
      {Array.from(done.typed).map((ch, i) =>
        done.wrong[i] ? (
          <span key={i} className="typo">
            {ch}
          </span>
        ) : (
          ch
        ),
      )}
    </div>
  );
}
