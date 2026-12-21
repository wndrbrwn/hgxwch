// 새벽세시 자료실 (3막). 디스켓으로 주소를 알게 되면(unlocked_areas: dawn_archive) 자료실에 보인다.
// 비밀번호와 로그 열기는 모두 서버가 판정한다 (PasswordAction, OpenLogAction). 로그 줄은 서버가 준 그대로만 그린다.
// 목록의 파일 id는 content/acts/act3.yaml dawn_archive.files를 따른다 (묶음 자리 log_filler는 열 수 없어 뺀다).
import { useState } from "react";
import type { LogView } from "../api/types";
import { useGame } from "../game/GameProvider";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

export const DAWN_AREA = "dawn_archive";
export const DAWN_LOGS: readonly string[] = [
  "log_971118",
  "log_971219_notice",
  "log_971220",
  "log_971221_0115",
  "log_971221_0222",
  "log_991222_v0",
  "log_991223_0412",
];

/** log_971221_0115 → "971221_0115.LOG" (당시 파일 이름 모양) */
export const logFileName = (id: string) => `${id.replace(/^log_/, "").toUpperCase()}.LOG`;

/** "물고기자리: 다들 잘 들어갔어?" → "[물고기자리] 다들 잘 들어갔어?" */
export function logLine(l: string): string {
  const m = /^([^:]{1,12}): (.*)$/.exec(l);
  return m ? `[${m[1]}] ${m[2]}` : l;
}

// 같은 세션에서 한 번 연 자료실은 다시 묻지 않는다 (서버도 이미 연 것으로 받는다)
const opened = new Set<string>();

export function DawnArchive({ onExit }: { onExit: () => void }) {
  const { act, state } = useGame();
  const sid = state.session?.session_id ?? "";
  const [open, setOpen] = useState(() => opened.has(sid));
  const [note, setNote] = useState<string | null>(null);
  const [log, setLog] = useState<LogView | null>(null);

  const submit = (t: string) => {
    setNote(null);
    if (t === "0" || t === "/나가기") return log ? setLog(null) : onExit();
    if (!open) {
      void act({ type: "password", target: DAWN_AREA, value: t }).then((res) => {
        if (res?.accepted) {
          opened.add(sid);
          setOpen(true);
        } else setNote("비밀번호가 맞지 않습니다.");
      });
      return;
    }
    const id = DAWN_LOGS[Number(t) - 1];
    if (!id) return;
    void act({ type: "open_log", log_id: id }).then((res) => {
      if (res?.accepted && res.log) setLog(res.log);
      else setNote("파일을 열 수 없습니다.");
    });
  };

  return (
    <div>
      <div className="hi">새벽세시 자료실</div>
      {!open && <div className="sys">비밀번호를 입력하세요.</div>}
      {open && !log &&
        DAWN_LOGS.map((id, i) => (
          <Pick key={id} block input={String(i + 1)} onPick={submit}>
            {`${String(i + 1).padStart(2, " ")}. ${logFileName(id)}`}
          </Pick>
        ))}
      {log && (
        <div role="log" aria-label={logFileName(log.id)}>
          <div className="dim">{`── ${logFileName(log.id)} ──`}</div>
          {log.lines.length === 0 ? <div className="dim">(내용 없음)</div> : log.lines.map((l, i) => <div key={i}>{logLine(l)}</div>)}
        </div>
      )}
      {note && <div className="sys">{note}</div>}
      <div className="dim">
        {open && !log ? "번호 : 열기 / " : ""}
        <Pick input="0" onPick={submit}>
          0 또는 /나가기 : 이전 화면
        </Pick>
      </div>
      <Prompt onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}
