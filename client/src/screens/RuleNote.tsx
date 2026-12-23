// 규칙 노트. 받은 편지의 규칙마다 진짜/가짜/모름, 작성자 추측, 메모를 적는다.
// 저장은 서버가 한다. 판정이나 단서 해금은 여기서 하지 않는다.
import { MEMBERS, nickClass } from "../game/handles";
import { isExit } from "../text/commands";
import { LINE_NOISY } from "../text/line";
import * as T from "../text/ruleNote";
import { HR } from "./hr";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LetterView } from "../api/types";
import { useGame } from "../game/GameProvider";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";
import { ScrollPane } from "../fx/Monitor";
import { COVER_HINT, EXIT_FAILED, EXIT_HINT } from "../text/letter";
import { finaleLines } from "./Finale";
import { applyNoteCommand, diffLetters, parseAccuse, type NoteEntry } from "./ruleNote";

/** 옆 칸에서 고를 수 있는 이름. none은 아무도 쓰지 않았다 */
export const SUSPECTS = [...MEMBERS, "none"] as const;

/** 종이(스크롤 칸)를 el이 맨 위에 오도록 넘긴다 */
function turnTo(el: HTMLElement | null): void {
  const page = el?.closest<HTMLElement>(".rn-page");
  if (el && page) page.scrollTop = el.offsetTop - page.offsetTop;
}

/** onExit이 있으면 나갈 때 대화방으로 옮기지 않고 그것을 부른다 (4막 PC방에서 겹쳐 열 때) */
export function RuleNote({ onExit }: { onExit?: () => void } = {}) {
  const { state, move, act, getLetter, refresh } = useGame();
  const versions = state.session?.letters ?? [];
  const notes = state.session?.rule_notes ?? [];
  const [letters, setLetters] = useState<LetterView[]>([]);
  // 편지를 읽는 중이거나 읽지 못한 것을 "받은 편지가 없다"고 하지 않는다
  const [reading, setReading] = useState<"busy" | "failed" | null>("busy");
  const [reload, setReload] = useState(0);
  const [msg, setMsg] = useState<string[]>([]);
  const sending = useRef(new Map<number, NoteEntry>());
  const accusing = useRef(false);
  // 노트를 펴 둔 동안 새로 알게 된 것. 노트를 덮지 않고 바로 보여 준다
  const [found, setFound] = useState<readonly string[]>([]);
  const [showClues, setShowClues] = useState(false);
  const clues = state.session?.clues ?? [];

  useEffect(() => {
    let live = true;
    setReading("busy");
    Promise.all(versions.map((v) => getLetter(v).catch(() => null))).then((all) => {
      if (!live) return;
      setLetters(all.filter((l): l is LetterView => l !== null));
      setReading(all.includes(null) ? "failed" : null);
    });
    return () => {
      live = false;
    };
  }, [versions.join(","), getLetter, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // 펼친 단서와 결과 줄은 규칙들 아래에 붙는다. 종이를 그 자리로 넘겨 준다 (화면 밖에 찍혀 아무 일 없는 것처럼 보이지 않게)
  const cluesAt = useRef<HTMLDivElement>(null);
  const msgAt = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (showClues) turnTo(cluesAt.current);
  }, [showClues]);
  useEffect(() => {
    if (msg.length) turnTo(msgAt.current);
  }, [msg]);
  // 적은 것의 답으로도, 조금 뒤 이벤트로도 온다. 노트를 펴기 전에 알던 것은 빼고, 이름과 설명은 상태에서 읽는다
  const before = useRef(state.clues);
  useEffect(() => {
    const got = state.clues.filter((id) => !before.current.includes(id));
    before.current = state.clues;
    if (!got.length) return;
    setFound(got);
    void refresh();
  }, [state.clues, refresh]);
  const news = clues.filter((c) => found.includes(c.id));
  useEffect(() => {
    if (news.length) turnTo(msgAt.current);
  }, [news.length, found]);

  const latest = letters[letters.length - 1];
  const rules = useMemo(() => (latest ? latest.lines.filter((l) => l.text != null) : []), [latest]);

  const submit = (t: string) => {
    setFound([]);
    if (isExit(t)) return onExit ? onExit() : void move("chat_room").then((ok) => !ok && setMsg([EXIT_FAILED]));
    if (reading === "failed") setReload((n) => n + 1); // 읽지 못한 편지가 있으면 무엇을 쳐도 다시 읽는다
    if (T.isClues(t)) {
      if (!showClues) void refresh(); // 이번 밤에 새로 알게 된 것까지
      return setShowClues((v) => !v);
    }
    if (t === T.COMPARE) {
      if (letters.length < 2) return setMsg([T.ONE_LETTER]);
      const lines: string[] = [];
      for (let i = 1; i < letters.length; i++) {
        const [from, to] = [letters[i - 1]!, letters[i]!];
        lines.push(T.diffLine(from.version, to.version, diffLetters(from, to)));
      }
      return setMsg(lines);
    }
    const act4 = state.session?.act === 4;
    const acc = act4 ? parseAccuse(t, rules.map((r) => r.no), notes) : null;
    if (acc && "error" in acc) return setMsg([acc.error]);
    if (acc) {
      // 지목은 규칙마다 한 번뿐이다. 두 번 눌러 두 번째 답이 첫 반응을 덮지 않게
      if (accusing.current) return;
      accusing.current = true;
      setMsg([]);
      void act({ type: "accuse", ...acc }).finally(() => (accusing.current = false)).then((r) => r && setMsg([T.accusedLine(acc.rule_no), ...finaleLines(r.events).map((l) => (l.who ? `[${l.who}] ${l.text}` : l.text))]));
      return;
    }
    // 앞서 보낸 것이 아직 돌아오지 않았으면 그 위에 적는다 (이어서 누른 진짜·작성자가 서로를 지우지 않게)
    const known = [...notes.filter((x) => !sending.current.has(x.rule_no)), ...sending.current.values()];
    const entry = applyNoteCommand(t, rules.map((r) => r.no), known);
    if (!entry) return setMsg([T.BAD_FORM]);
    setMsg([]);
    sending.current.set(entry.rule_no, entry);
    void act({ type: "rule_note", entry }).then(() => {
      if (sending.current.get(entry.rule_no) === entry) sending.current.delete(entry.rule_no);
    });
  };

  // 눌러서 고른 규칙. 옆 칸에서 진짜·가짜와 쓴 사람을 고른다 (치는 명령과 같은 길)
  const [sel, setSel] = useState<number | null>(null);
  const cur = rules.find((r) => r.no === sel);
  const curNote = notes.find((x) => x.rule_no === sel);
  return (
    <div className="lt-play">
      <div className="hi">{T.TITLE}</div>
      <div className="dim">
        <Pick input="0" onPick={submit}>
          {onExit ? COVER_HINT : EXIT_HINT}
        </Pick>
      </div>
      <div>{HR}</div>
      {/* 머리줄과 아래 안내는 고정, 규칙·알게 된 것·결과 줄만 스크롤 (규칙이 늘어도 머리줄이 밀려 올라가지 않게) */}
      <div className="rn-cols">
      <ScrollPane className="lt-body rn-page" start="top">
        {reading === "failed" && <div className="sys">{LINE_NOISY}</div>}
        {rules.length === 0 && reading !== "failed" && <div className="dim">{reading ? T.LOADING : T.NO_LETTERS}</div>}
        {rules.length > 0 && notes.length === 0 && <div className="dim" style={{ whiteSpace: "pre-wrap" }}>{T.BLANK_NOTE}</div>}
        {rules.map((r) => {
          const n = notes.find((x) => x.rule_no === r.no);
          return (
            <div
              key={r.no}
              className={`rn-rule rn-${n?.status ?? "unknown"}${r.struck ? " struck" : ""}${sel === r.no ? " sel" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSel(sel === r.no ? null : r.no)}
            >
              {T.ruleLine({ no: r.no, text: r.text ?? "", status: n?.status ?? "unknown", author: n?.author_guess ?? null, accused: n?.accused ?? false, memo: n?.memo ?? "" })}
            </div>
          );
        })}
        <div>{HR}</div>
        {showClues && (
          <div ref={cluesAt} role="list" aria-label={T.KNOWN}>
            <div className="dim">{T.KNOWN_HEAD}</div>
            {clues.length === 0 && <div className="dim">{T.KNOWN_NONE}</div>}
            {clues.map((c) => (
              <div key={c.id} role="listitem">{`· ${c.name}${c.description ? ` : ${c.description}` : ""}`}</div>
            ))}
            <div>{HR}</div>
          </div>
        )}
        <div ref={msgAt}>
          {news.map((c) => (
            <div key={c.id} role="status">
              <div className="hi">{T.foundLine(c.name)}</div>
              {c.description && <div>{c.description}</div>}
            </div>
          ))}
          {msg.map((m, i) => (
            <div key={i} className="sys">
              {m}
            </div>
          ))}
        </div>
      </ScrollPane>
      <div className="rn-side" role="group" aria-label={T.PICKED}>
        {cur ? (
          <>
            <div className="hi">{T.pickedNo(cur.no)}</div>
            {T.STATUSES.map((k) => (
              <Pick key={k} block input={T.statusInput(cur.no, k)} onPick={submit}>
                {`${(curNote?.status ?? "unknown") === k ? "●" : "○"} ${T.STATUS_LABEL[k]}`}
              </Pick>
            ))}
            <div className="dim">{T.WHO_WROTE}</div>
            {SUSPECTS.map((h) => (
              <Pick key={h} block input={T.authorInput(cur.no, h)} onPick={submit}>
                {curNote?.author_guess === h ? "▶ " : "  "}
                <span className={nickClass(h)}>{T.suspectLabel(h)}</span>
              </Pick>
            ))}
            {state.session?.act === 4 && curNote?.author_guess && !curNote.accused && (
              <Pick block input={T.accuseInput(cur.no, curNote.author_guess)} onPick={submit}>
                <span className="sys">{T.ACCUSE_BUTTON}</span>
              </Pick>
            )}
          </>
        ) : (
          <div className="dim">{T.PICK_HINT}</div>
        )}
      </div>
      </div>
      <div className="dim">
        {`${T.FORM_HINT}\n`}
        <Pick input={T.COMPARE} onPick={submit}>
          {T.COMPARE_HINT}
        </Pick>
        {" · "}
        <Pick input={T.CLUES} onPick={submit}>
          {T.cluesHint(clues.length)}
        </Pick>
        {` · ${onExit ? T.COVER_HINT : T.TO_ROOM_HINT}`}
      </div>
      {state.session?.act === 4 && <div className="dim">{T.ACCUSE_HINT}</div>}
      <Prompt onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}
