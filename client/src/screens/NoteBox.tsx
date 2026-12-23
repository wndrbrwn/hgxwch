// 쪽지함 (style-guide 1.3 "쪽지함 정리"). 이 세션에 받은 쪽지(note_from)를 모아 읽고 지운다.
// 읽음·지우기는 화면 정리일 뿐이라 서버에 알리지 않는다. 쪽지 본문은 서버가 준 그대로.
// 명령: 번호 = 읽기, "지우기 번호"(또는 /지우기) = 지우기, 0 = 대화방으로.
import * as T from "../text/lists";
import { isExit } from "../text/commands";
import { useState } from "react";
import { useGame } from "../game/GameProvider";
import type { NoteItem } from "../game/state";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";
import { padCells } from "../text/cells";

export type NoteCmd = { kind: "read"; no: number } | { kind: "delete"; no: number } | { kind: "back" } | null;

export function parseNoteInput(t: string): NoteCmd {
  const s = t.trim();
  if (isExit(s)) return { kind: "back" };
  if (/^\d+$/.test(s)) return { kind: "read", no: Number(s) };
  const no = T.deleteNo(s);
  return no !== null ? { kind: "delete", no } : null;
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
    if (!c) return setMsg(T.BAD_COMMAND);
    if (c.kind === "back") return open ? setOpen(null) : onExit();
    const note = at(c.no);
    if (!note) return setMsg(T.NO_SUCH_NOTE);
    if (c.kind === "read") {
      readNote(note.n);
      return setOpen(note);
    }
    deleteNote(note.n);
    if (open?.n === note.n) setOpen(null);
    setMsg(T.noteDeleted(c.no));
  };

  const unread = notes.filter((x) => !x.read).length;
  return (
    <div data-notebox>
      <div className="hi">{T.noteBoxTitle(notes.length, unread)}</div>
      {open ? (
        <div>
          <div className="dim">{T.noteHead(open.handle, open.at)}</div>
          {open.text && <div className="note">{open.text}</div>}
          {open.letter && <div className="dim">{T.attached(open.letter)}</div>}
        </div>
      ) : (
        <div>
          {notes.length === 0 && <div className="dim">{T.NO_NOTES}</div>}
          {notes.map((x, i) => (
            <Pick key={x.n} block input={String(i + 1)} onPick={submit}>
              {`${String(i + 1).padStart(2)}. ${x.read ? "  " : "N "}${padCells(x.handle, 12)} ${x.at ?? "--:--"}  ${cut(x.text || (x.letter ? T.attachedShort(x.letter) : ""), 24)}`}
            </Pick>
          ))}
        </div>
      )}
      {msg && <div className="sys">{msg}</div>}
      <div className="dim">
        {T.NOTE_HINT}
        <Pick input="0" onPick={submit}>
          {open ? T.TO_LIST : T.TO_ROOM}
        </Pick>
      </div>
      <Prompt onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}
