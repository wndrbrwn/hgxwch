// 쪽지함 (style-guide 1.3 "쪽지함 정리"). 이 세션에 받은 쪽지(note_from)를 모아 읽고 지운다.
// 읽음·지우기는 화면 정리일 뿐이라 서버에 알리지 않는다. 쪽지 본문은 서버가 준 그대로.
// 명령: 번호 = 읽기, "지우기 번호"(또는 /지우기) = 지우기, 0 = 대화방으로.
import { useState } from "react";
import { useGame } from "../game/GameProvider";
import type { NoteItem } from "../game/state";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";
import { padCells } from "./Menu";

export type NoteCmd = { kind: "read"; no: number } | { kind: "delete"; no: number } | { kind: "back" } | null;

export function parseNoteInput(t: string): NoteCmd {
  const s = t.trim();
  if (s === "0" || s === "/나가기" || s === "/q" || s === "/ㅂ") return { kind: "back" };
  if (/^\d+$/.test(s)) return { kind: "read", no: Number(s) };
  const m = /^\/?(?:지우기|삭제|d)\s*(\d+)$/i.exec(s);
  return m ? { kind: "delete", no: Number(m[1]) } : null;
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function NoteBox({ onExit }: { onExit: () => void }) {
  const { state, readNote, deleteNote } = useGame();
  const notes = state.notes;
  const [open, setOpen] = useState<NoteItem | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // 화면 번호는 지금 남은 쪽지를 위에서부터 센다
  const at = (no: number) => notes[no - 1];

  const submit = (t: string) => {
    setMsg(null);
    const c = parseNoteInput(t);
    if (!c) return;
    if (c.kind === "back") return open ? setOpen(null) : onExit();
    const note = at(c.no);
    if (!note) return setMsg("그런 번호의 쪽지가 없습니다.");
    if (c.kind === "read") {
      readNote(note.n);
      return setOpen(note);
    }
    deleteNote(note.n);
    if (open?.n === note.n) setOpen(null);
    setMsg(`${c.no}번 쪽지를 지웠습니다.`);
  };

  const unread = notes.filter((x) => !x.read).length;
  return (
    <div data-notebox>
      <div className="hi">{`쪽지함 (${notes.length}통, 새 쪽지 ${unread}통)`}</div>
      {open ? (
        <div>
          <div className="dim">{`보낸 사람 : ${open.handle}${open.at ? `   받은 시각 : ${open.at}` : ""}`}</div>
          {open.text && <div className="note">{open.text}</div>}
          {open.letter && <div className="dim">{`첨부 : 편지 ${open.letter}   (대화방에서 /편지)`}</div>}
        </div>
      ) : (
        <div>
          {notes.length === 0 && <div className="dim">받은 쪽지가 없습니다.</div>}
          {notes.map((x, i) => (
            <Pick key={x.n} block input={String(i + 1)} onPick={submit}>
              {`${String(i + 1).padStart(2)}. ${x.read ? "  " : "N "}${padCells(x.handle, 12)} ${x.at ?? "--:--"}  ${cut(x.text || (x.letter ? `[첨부] 편지 ${x.letter}` : ""), 24)}`}
            </Pick>
          ))}
        </div>
      )}
      {msg && <div className="sys">{msg}</div>}
      <div className="dim">
        {"번호 : 읽기 / 지우기 번호 / "}
        <Pick input="0" onPick={submit}>
          {open ? "0 : 목록" : "0 : 대화방"}
        </Pick>
      </div>
      <Prompt onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}
