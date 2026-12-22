// 규칙 노트. 받은 편지의 규칙마다 진짜/가짜/모름, 작성자 추측, 메모를 적는다.
// 저장은 서버가 한다. 판정이나 단서 해금은 여기서 하지 않는다.
import { HR } from "./hr";
import { useEffect, useMemo, useState } from "react";
import type { LetterView } from "../api/types";
import { useGame } from "../game/GameProvider";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";
import { ScrollPane } from "../fx/Monitor";
import { EXIT_FAILED, EXIT_HINT, EXIT_INPUTS } from "./Letter";
import { applyNoteCommand, diffLetters, parseAccuse, STATUS_LABEL } from "./ruleNote";

/** onExit이 있으면 나갈 때 대화방으로 옮기지 않고 그것을 부른다 (4막 PC방에서 겹쳐 열 때) */
export function RuleNote({ onExit }: { onExit?: () => void } = {}) {
  const { state, move, act, getLetter, refresh } = useGame();
  const versions = state.session?.letters ?? [];
  const notes = state.session?.rule_notes ?? [];
  const [letters, setLetters] = useState<LetterView[]>([]);
  const [msg, setMsg] = useState<string[]>([]);
  const [showClues, setShowClues] = useState(false);
  const clues = state.session?.clues ?? [];

  useEffect(() => {
    let live = true;
    Promise.all(versions.map((v) => getLetter(v).catch(() => null))).then((all) => {
      if (live) setLetters(all.filter((l): l is LetterView => l !== null));
    });
    return () => {
      live = false;
    };
  }, [versions.join(","), getLetter]); // eslint-disable-line react-hooks/exhaustive-deps

  const latest = letters[letters.length - 1];
  const rules = useMemo(() => (latest ? latest.lines.filter((l) => l.text != null) : []), [latest]);

  const submit = (t: string) => {
    if (EXIT_INPUTS.has(t)) return onExit ? onExit() : void move("chat_room").then((ok) => !ok && setMsg([EXIT_FAILED]));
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
      setMsg([]);
      void act({ type: "accuse", ...acc }).then((r) => r && setMsg([`${acc.rule_no}번 규칙을 지목했습니다.`]));
      return;
    }
    const entry = applyNoteCommand(t, rules.map((r) => r.no), notes);
    if (!entry) return setMsg(["형식: 번호 진짜|가짜|모름 / 번호 작성자 대화명|없음 / 번호 메모 글"]);
    setMsg([]);
    void act({ type: "rule_note", entry });
  };

  return (
    <div className="lt-play">
      <div className="hi">[규칙 노트]</div>
      <div className="dim">
        <Pick input="0" onPick={submit}>
          {EXIT_HINT}
        </Pick>
      </div>
      <div>{HR}</div>
      {/* 머리줄과 아래 안내는 고정, 규칙·알게 된 것·결과 줄만 스크롤 (규칙이 늘어도 머리줄이 밀려 올라가지 않게) */}
      <ScrollPane className="lt-body">
        {rules.length === 0 && <div className="dim">받은 편지가 없습니다.</div>}
        {rules.map((r) => {
          const n = notes.find((x) => x.rule_no === r.no);
          const guess = n?.author_guess ? (n.author_guess === "none" ? "없음" : n.author_guess) : "-";
          return (
            <div key={r.no} className={r.struck ? "struck" : undefined}>
              {`${r.no}. ${r.text} [${STATUS_LABEL[n?.status ?? "unknown"]}] 작성자:${guess}${n?.accused ? " (지목함)" : ""}${n?.memo ? ` / ${n.memo}` : ""}`}
            </div>
          );
        })}
        <div>{HR}</div>
        {showClues && (
          <div role="list" aria-label="알게 된 것">
            <div className="dim">──── 알게 된 것 ────</div>
            {clues.length === 0 && <div className="dim">아직 없습니다.</div>}
            {clues.map((c) => (
              <div key={c.id} role="listitem">{`· ${c.name}${c.description ? ` : ${c.description}` : ""}`}</div>
            ))}
            <div>{HR}</div>
          </div>
        )}
        {msg.map((m, i) => (
          <div key={i} className="sys">
            {m}
          </div>
        ))}
      </ScrollPane>
      <div className="dim">
        {"번호 진짜|가짜|모름 · 번호 작성자 대화명|없음 · 번호 메모 글 · /비교 · "}
        <Pick input="/단서" onPick={submit}>
          {`/단서 : 알게 된 것 (${clues.length})`}
        </Pick>
        {" · 0 또는 /q : 대화방"}
      </div>
      {state.session?.act === 4 && <div className="dim">번호 지목 대화명|없음 (규칙마다 한 번)</div>}
      <Prompt onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}
