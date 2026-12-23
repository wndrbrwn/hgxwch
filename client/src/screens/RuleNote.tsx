// 규칙 노트. 받은 편지의 규칙마다 진짜/가짜/모름, 작성자 추측, 메모를 적는다.
// 저장은 서버가 한다. 판정이나 단서 해금은 여기서 하지 않는다.
import { isExit } from "../text/commands";
import { HR } from "./hr";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LetterView } from "../api/types";
import { useGame } from "../game/GameProvider";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";
import { ScrollPane } from "../fx/Monitor";
import { COVER_HINT, EXIT_FAILED, EXIT_HINT } from "./Letter";
import { finaleLines } from "./Finale";
import { nickClass } from "./ChatRoom";
import { applyNoteCommand, diffLetters, parseAccuse, STATUS_LABEL, type NoteEntry } from "./ruleNote";

/** 옆 칸에서 고를 수 있는 이름. 순서는 회원 목록 순서일 뿐이다 */
export const SUSPECTS = ["0000", "별사탕", "브릿팝", "출근중", "새벽세시", "은하수", "없음"] as const;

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
  const [msg, setMsg] = useState<string[]>([]);
  const sending = useRef(new Map<number, NoteEntry>());
  const accusing = useRef(false);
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
  }, [versions.join(","), getLetter]); // eslint-disable-line react-hooks/exhaustive-deps

  // 펼친 단서와 결과 줄은 규칙들 아래에 붙는다. 종이를 그 자리로 넘겨 준다 (화면 밖에 찍혀 아무 일 없는 것처럼 보이지 않게)
  const cluesAt = useRef<HTMLDivElement>(null);
  const msgAt = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (showClues) turnTo(cluesAt.current);
  }, [showClues]);
  useEffect(() => {
    if (msg.length) turnTo(msgAt.current);
  }, [msg]);

  const latest = letters[letters.length - 1];
  const rules = useMemo(() => (latest ? latest.lines.filter((l) => l.text != null) : []), [latest]);

  const submit = (t: string) => {
    if (isExit(t)) return onExit ? onExit() : void move("chat_room").then((ok) => !ok && setMsg([EXIT_FAILED]));
    if (t === "/단서" || t === "단서") {
      if (!showClues) void refresh(); // 이번 밤에 새로 알게 된 것까지
      return setShowClues((v) => !v);
    }
    if (t === "/비교") {
      if (letters.length < 2) return setMsg(["비교할 편지가 하나뿐입니다."]);
      const lines: string[] = [];
      for (let i = 1; i < letters.length; i++) {
        const d = diffLetters(letters[i - 1]!, letters[i]!);
        lines.push(`${letters[i - 1]!.version} → ${letters[i]!.version} : ${d.length ? d.join(", ") : "달라진 곳 없음"}`);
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
      void act({ type: "accuse", ...acc }).finally(() => (accusing.current = false)).then((r) => r && setMsg([`${acc.rule_no}번 규칙을 지목했습니다.`, ...finaleLines(r.events).map((l) => (l.who ? `[${l.who}] ${l.text}` : l.text))]));
      return;
    }
    // 앞서 보낸 것이 아직 돌아오지 않았으면 그 위에 적는다 (이어서 누른 진짜·작성자가 서로를 지우지 않게)
    const known = [...notes.filter((x) => !sending.current.has(x.rule_no)), ...sending.current.values()];
    const entry = applyNoteCommand(t, rules.map((r) => r.no), known);
    if (!entry) return setMsg(["형식: 번호 진짜|가짜|모름 / 번호 작성자 대화명|없음 / 번호 메모 글"]);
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
      <div className="hi">[규칙 노트]</div>
      <div className="dim">
        <Pick input="0" onPick={submit}>
          {onExit ? COVER_HINT : EXIT_HINT}
        </Pick>
      </div>
      <div>{HR}</div>
      {/* 머리줄과 아래 안내는 고정, 규칙·알게 된 것·결과 줄만 스크롤 (규칙이 늘어도 머리줄이 밀려 올라가지 않게) */}
      <div className="rn-cols">
      <ScrollPane className="lt-body rn-page" start="top">
        {reading === "failed" && <div className="sys">*** 통신 상태가 고르지 않습니다 ***</div>}
        {rules.length === 0 && reading !== "failed" && <div className="dim">{reading ? "불러오는 중..." : "받은 편지가 없습니다."}</div>}
        {rules.map((r) => {
          const n = notes.find((x) => x.rule_no === r.no);
          const guess = n?.author_guess ? (n.author_guess === "none" ? "없음" : n.author_guess) : "-";
          return (
            <div
              key={r.no}
              className={`rn-rule rn-${n?.status ?? "unknown"}${r.struck ? " struck" : ""}${sel === r.no ? " sel" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSel(sel === r.no ? null : r.no)}
            >
              {`${r.no}. ${r.text} [${STATUS_LABEL[n?.status ?? "unknown"]}] 작성자:${guess}${n?.accused ? " (지목함)" : ""}${n?.memo ? ` / ${n.memo}` : ""}`}
            </div>
          );
        })}
        <div>{HR}</div>
        {showClues && (
          <div ref={cluesAt} role="list" aria-label="알게 된 것">
            <div className="dim">──── 알게 된 것 ────</div>
            {clues.length === 0 && <div className="dim">아직 없습니다.</div>}
            {clues.map((c) => (
              <div key={c.id} role="listitem">{`· ${c.name}${c.description ? ` : ${c.description}` : ""}`}</div>
            ))}
            <div>{HR}</div>
          </div>
        )}
        <div ref={msgAt}>
          {msg.map((m, i) => (
            <div key={i} className="sys">
              {m}
            </div>
          ))}
        </div>
      </ScrollPane>
      <div className="rn-side" role="group" aria-label="고른 규칙">
        {cur ? (
          <>
            <div className="hi">{`${cur.no}번`}</div>
            {(["진짜", "가짜", "모름"] as const).map((k) => (
              <Pick key={k} block input={`${cur.no} ${k}`} onPick={submit}>
                {`${STATUS_LABEL[curNote?.status ?? "unknown"] === k ? "●" : "○"} ${k}`}
              </Pick>
            ))}
            <div className="dim">누가 썼나</div>
            {SUSPECTS.map((h) => (
              <Pick key={h} block input={`${cur.no} 작성자 ${h}`} onPick={submit}>
                {(curNote?.author_guess === "none" ? "없음" : curNote?.author_guess) === h ? "▶ " : "  "}
                <span className={nickClass(h)}>{h === "없음" ? "아무도 아님" : h}</span>
              </Pick>
            ))}
            {state.session?.act === 4 && curNote?.author_guess && !curNote.accused && (
              <Pick block input={`${cur.no} 지목 ${curNote.author_guess === "none" ? "없음" : curNote.author_guess}`} onPick={submit}>
                <span className="sys">[ 지목한다 ]</span>
              </Pick>
            )}
          </>
        ) : (
          <div className="dim">{"규칙을 누르면\n여기서 고를 수\n있습니다."}</div>
        )}
      </div>
      </div>
      <div className="dim">
        {"번호 진짜|가짜|모름 · 번호 작성자 대화명|없음 · 번호 메모 글\n"}
        <Pick input="/비교" onPick={submit}>
          /비교 : 지난 편지와 비교
        </Pick>
        {" · "}
        <Pick input="/단서" onPick={submit}>
          {`/단서 : 알게 된 것 (${clues.length})`}
        </Pick>
        {onExit ? " · 0 또는 /q : 덮기" : " · 0 또는 /q : 대화방"}
      </div>
      {state.session?.act === 4 && <div className="dim">번호 지목 대화명|없음 (규칙마다 한 번)</div>}
      <Prompt onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}
