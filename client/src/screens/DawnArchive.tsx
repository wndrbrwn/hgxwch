// 새벽세시 자료실 (3막). 디스켓으로 주소를 알게 되면(unlocked_areas: dawn_archive) 자료실에 보인다.
// 비밀번호, 파일 목록, 로그 열기는 모두 서버가 판정한다 (PasswordAction, ListLogsAction, OpenLogAction).
// 목록과 로그 줄은 서버가 준 그대로만 그린다. 목록은 10개씩 쪽을 넘긴다 (게시판과 같은 명령).
import { LINE_NOISY } from "../text/line";
import { isExit } from "../text/commands";
import { useEffect, useState } from "react";
import type { LogView } from "../api/types";
import { useGame } from "../game/GameProvider";
import { parseBbsInput, PAGE_SIZE } from "./Bbs";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

export const DAWN_AREA = "dawn_archive";

/** log_971221_0115 → "971221_0115.LOG", 일상 로그 log_f_980305 → "980305.LOG" (당시 파일 이름 모양) */
export const logFileName = (id: string) => `${id.replace(/^log_(?:f_)?/, "").toUpperCase()}.LOG`;

/** "[97/11/18 00:33] 물고기자리: 미안하다" → "[97/11/18 00:33] [물고기자리] 미안하다",
 * "물고기자리: 다들 잘 들어갔어?" → "[물고기자리] 다들 잘 들어갔어?" */
export function logLine(l: string): string {
  const m = /^(\[\d\d\/\d\d\/\d\d \d\d:\d\d\] )?([^:[\]]{1,12}): (.*)$/.exec(l);
  return m ? `${m[1] ?? ""}[${m[2]}] ${m[3]}` : l;
}

// 같은 세션에서 한 번 연 자료실은 다시 묻지 않는다 (서버도 이미 연 것으로 받는다)
const opened = new Set<string>();

export function DawnArchive({ onExit }: { onExit: () => void }) {
  const { act, state } = useGame();
  const sid = state.session?.session_id ?? "";
  const [open, setOpen] = useState(() => opened.has(sid));
  const [ids, setIds] = useState<string[] | null>(null);
  const [page, setPage] = useState(1);
  const [note, setNote] = useState<string | null>(null);
  const [log, setLog] = useState<LogView | null>(null);

  // 열린 뒤 파일 목록은 서버에 묻는다 (닫혀 있으면 accepted=false)
  useEffect(() => {
    if (!open) return;
    let live = true;
    void act({ type: "list_logs" }).then((res) => {
      if (!live) return;
      if (res?.accepted && res.log_ids) setIds(res.log_ids);
      else setNote("자료실을 읽을 수 없습니다.");
    });
    return () => {
      live = false;
    };
  }, [open, act]);

  const pages = Math.max(1, Math.ceil((ids?.length ?? 0) / PAGE_SIZE));

  const submit = (t: string) => {
    setNote(null);
    if (isExit(t)) return log ? setLog(null) : onExit();
    if (!open) {
      void act({ type: "password", target: DAWN_AREA, value: t }).then((res) => {
        if (res?.accepted) {
          opened.add(sid);
          setOpen(true);
        } else setNote(res ? "비밀번호가 맞지 않습니다." : LINE_NOISY);
      });
      return;
    }
    if (log) return;
    const c = parseBbsInput(t);
    if (c?.kind === "page") {
      const next = page + c.delta;
      if (next < 1 || next > pages) setNote(c.delta > 0 ? "마지막 쪽입니다." : "첫 쪽입니다.");
      else setPage(next);
      return;
    }
    if (c?.kind !== "read") return;
    const id = ids?.[c.index - 1];
    if (!id) return;
    void act({ type: "open_log", log_id: id }).then((res) => {
      if (res?.accepted && res.log) setLog(res.log);
      else setNote("파일을 열 수 없습니다.");
    });
  };

  const shown = ids?.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) ?? [];

  return (
    <div>
      <div className="hi">새벽세시 자료실</div>
      {!open && <div className="sys">비밀번호를 입력하세요.</div>}
      {open && !log && ids?.length === 0 && <div className="dim">파일이 없습니다.</div>}
      {open &&
        !log &&
        shown.map((id, i) => {
          const no = (page - 1) * PAGE_SIZE + i + 1;
          return (
            <Pick key={id} block input={String(no)} onPick={submit}>
              {`${String(no).padStart(2, " ")}. ${logFileName(id)}`}
            </Pick>
          );
        })}
      {log && (
        <div role="log" aria-label={logFileName(log.id)}>
          <div className="dim">{`── ${logFileName(log.id)} ──`}</div>
          {log.lines.length === 0 ? <div className="dim">(내용 없음)</div> : log.lines.map((l, i) => <div key={i}>{logLine(l)}</div>)}
        </div>
      )}
      {note && <div className="sys">{note}</div>}
      <div className="dim">
        {open && !log && ids ? `[${page}/${pages}쪽]  번호 : 열기 / ` : ""}
        {open && !log && pages > 1 && (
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
        <Pick input="0" onPick={submit}>
          0 또는 /나가기 : 이전 화면
        </Pick>
      </div>
      <Prompt onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}
