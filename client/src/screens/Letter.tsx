// 편지 뷰어. 받은 버전을 보여 주고, 지워진 줄은 쓰인 뒤 줄이 그어진다.
import { HR } from "./hr";
import { useEffect, useState } from "react";
import { ApiError } from "../api/client";
import type { LetterView } from "../api/types";
import { useGame } from "../game/GameProvider";
import { useTypewriter } from "../fx/useTypewriter";
import { ScrollPane } from "../fx/Monitor";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

/** 편지함·규칙 노트에서 대화방으로 돌아가는 입력 */
export const EXIT_INPUTS = new Set(["0", "/나가기", "/q", "/Q", "/ㅂ"]);
export const EXIT_HINT = "※ 대화방으로 돌아가기 0 또는 /q";
/** 4막 PC방에서 겹쳐 열었을 때. 돌아갈 대화방이 없다 */
export const COVER_HINT = "※ 덮기 0 또는 /q";
export const EXIT_FAILED = "대화방으로 돌아가지 못했습니다. 잠시 후 다시 입력하세요.";

const GLYPHS = ["▒", "░", "▓", "□"];

/** 글자 깨짐. 단계가 높을수록 많이 깨진다. 같은 입력은 항상 같은 결과다 (다시 그려도 흔들리지 않는다). */
export function corrupt(text: string, level: number): string {
  if (level <= 0) return text;
  const every = Math.max(2, 14 - level * 3);
  let i = 0;
  let out = "";
  for (const ch of text) {
    i++;
    out += ch.trim() !== "" && (i * 7 + level * 5) % every === 0 ? (GLYPHS[(i + level) % GLYPHS.length] ?? "▒") : ch;
  }
  return out;
}

export interface Segment {
  text: string;
  struck: boolean;
}

/** 편지를 줄 단위 조각으로 나눈다. text가 null인 줄은 번호만 남은 빈 줄이다. */
export function toSegments(letter: LetterView): Segment[] {
  const c = letter.corruption ?? 0;
  const segs: Segment[] = letter.header.split("\n").map((t) => ({ text: corrupt(t, c), struck: false }));
  segs.push({ text: "", struck: false });
  for (const l of letter.lines) {
    segs.push({ text: `${l.no}. ${l.text == null ? "" : corrupt(l.text, c)}`.trimEnd(), struck: !!l.struck });
  }
  segs.push({ text: "", struck: false });
  for (const t of letter.footer.split("\n")) segs.push({ text: corrupt(t, c), struck: false });
  return segs;
}

/** 전체에서 n글자까지 썼을 때 각 조각이 보여 줄 글자와 완료 여부 (줄바꿈도 한 글자 시간으로 센다) */
export function visibleParts(segs: readonly Segment[], n: number): { shown: string; done: boolean }[] {
  let left = n;
  return segs.map((s) => {
    const take = Math.max(0, Math.min(s.text.length, left));
    left -= s.text.length + 1;
    return { shown: s.text.slice(0, take), done: take >= s.text.length && left >= 0 };
  });
}

export function LetterBody({ letter, cps }: { letter: LetterView; cps: number }) {
  const segs = toSegments(letter);
  const total = segs.reduce((a, s) => a + s.text.length + 1, 0);
  const typed = useTypewriter("x".repeat(total), cps).length;
  const parts = visibleParts(segs, typed);
  return (
    <div role="document" aria-label={`편지 ${letter.version}`}>
      {segs.map((s, i) => {
        const p = parts[i];
        // 아직 쓰기 시작하지 않은 줄은 그리지 않는다. 본문 칸이 쓰는 줄을 따라 내려간다 (빈 줄만 미리 깔려 아래로 밀리지 않게)
        if (i > 0 && !parts[i - 1]?.done) return null;
        // 줄이 다 쓰인 뒤에야 긋는다 (쓰고 → 지운다)
        const struck = s.struck && p?.done;
        return (
          <div key={i} className={struck ? "struck" : undefined}>
            {p?.shown || " "}
          </div>
        );
      })}
    </div>
  );
}

/** 편지 지우기 (규칙 2). "/삭제"는 편지 하나, "/지우기 N"은 본문 N번 줄. 위반 판정과 편지가 남는지는 서버가 정한다 */
export type LetterEditReq = { kind: "delete_letter" } | { kind: "delete_line"; line: number };
export function parseLetterEdit(t: string): LetterEditReq | null {
  const c = t.trim();
  if (c === "/삭제" || c === "삭제") return { kind: "delete_letter" };
  const m = /^\/?지우기\s+(\d+)$/.exec(c);
  return m ? { kind: "delete_line", line: Number(m[1]) } : null;
}
export const YES_INPUTS = new Set(["y", "Y", "ㅛ", "예"]);

/** onExit이 있으면 나갈 때 대화방으로 옮기지 않고 그것을 부른다 (4막 PC방에서 겹쳐 열 때) */
export function Letter({ onExit }: { onExit?: () => void } = {}) {
  const { state, move, getLetter, timing, act } = useGame();
  const [info, setInfo] = useState<string | null>(null);
  const versions = state.session?.letters ?? [];
  const [sel, setSel] = useState(Math.max(0, versions.length - 1));
  const [letter, setLetter] = useState<LetterView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [exitErr, setExitErr] = useState(false);
  // 지운 편지는 목록에서 빠진다. 보던 자리가 없어지면 남은 마지막 편지를 본다
  const version = versions[Math.min(sel, versions.length - 1)];
  // 지우기 확인 (Y/N) 중인 요청
  const [confirm, setConfirm] = useState<LetterEditReq | null>(null);
  const edit = async (req: LetterEditReq) => {
    if (!version) return;
    const res = await act(
      req.kind === "delete_letter"
        ? { type: "letter_edit", version, kind: "delete_letter", line_no: null }
        : { type: "letter_edit", version, kind: "delete_line", line_no: req.line },
    );
    if (!res) return; // 통신 오류는 GameProvider가 알린다
    setInfo(res.accepted ? "삭제되었습니다." : "지울 수 없습니다.");
    // 줄이 그어졌을 수 있으니 다시 읽는다. 편지를 통째로 지웠으면 목록이 줄며 화면이 바뀐다
    if (res.accepted && req.kind === "delete_line") void getLetter(version).then(setLetter, () => undefined);
  };

  useEffect(() => {
    if (version == null) return setLetter(null);
    let live = true;
    setLetter(null);
    setErr(null);
    getLetter(version)
      .then((l) => live && setLetter(l))
      .catch((e: unknown) => {
        if (!live) return;
        setErr(e instanceof ApiError && e.status === 404 ? "받은 편지가 없습니다." : "*** 통신 상태가 고르지 않습니다 ***");
      });
    return () => {
      live = false;
    };
  }, [getLetter, version]);

  const submit = (t: string) => {
    if (confirm) {
      setConfirm(null);
      if (YES_INPUTS.has(t.trim())) return void edit(confirm);
      return setInfo("취소했습니다.");
    }
    const e = parseLetterEdit(t);
    if (e && version) {
      if (e.kind === "delete_line" && !letter?.lines.some((l) => l.no === e.line && l.text != null)) return setInfo("그런 줄이 없습니다.");
      return setConfirm(e);
    }
    if (EXIT_INPUTS.has(t)) return onExit ? onExit() : void move("chat_room").then((ok) => setExitErr(!ok));
    if (t === "/정보" || t === "정보") return void senderInfo();
    const n = Number(t);
    if (Number.isInteger(n) && n >= 1 && n <= versions.length) {
      setSel(n - 1);
      setInfo(null);
    }
  };
  const from = letter ? letter.from_handle || "(알 수 없음)" : "";
  // 보낸 사람 정보: 서버가 이벤트로 답하면 그 문구, 아니면 대화명만
  const senderInfo = async () => {
    if (!version) return;
    const res = await act({ type: "command", command: "/정보", target: `${version}_sender` });
    const said = (res?.events ?? []).flatMap((e) => ("step" in e && e.step === "system_msg" ? [e.text] : []));
    setInfo(said.length ? said.join(" ") : `대화명 : ${from}`);
  };
  return (
    <div className="lt-play">
      <div className="hi">
        {letter ? `[편지함] ${letter.version} · 보낸이 ${from} · ${letter.received_at.replace("T", " ")}` : "[편지함]"}
      </div>
      <div className="dim">
        <Pick input="0" onPick={submit}>
          {onExit ? COVER_HINT : EXIT_HINT}
        </Pick>
      </div>
      <div>{HR}</div>
      {/* 머리줄과 아래 안내는 고정, 편지 본문만 이 칸에서 스크롤한다 (긴 편지에서 머리줄이 밀려 올라가지 않게) */}
      <ScrollPane className={`lt-body${letter ? " lt-paper" : ""}`}>
        {versions.length === 0 && <div className="dim">받은 편지가 없습니다.</div>}
        {err && <div className="sys">{err}</div>}
        {letter && <LetterBody key={letter.version} letter={letter} cps={timing.typeCps * 4} />}
      </ScrollPane>
      <div>{HR}</div>
      {info && <div className="sys">{info}</div>}
      {confirm && (
        <div className="hi">
          {confirm.kind === "delete_letter" ? "이 편지를 지우시겠습니까? (Y/N)" : `${confirm.line}번 줄을 지우시겠습니까? (Y/N)`}
        </div>
      )}
      <div className="dim">
        {versions.length > 1 ? `1~${versions.length} : 편지 고르기   ` : ""}
        <Pick input="/정보" onPick={submit}>
          /정보 : 보낸 사람
        </Pick>
        {version && (
          <>
            {"   "}
            <Pick input="/삭제" onPick={submit}>
              /삭제 : 지우기
            </Pick>
          </>
        )}
        {onExit ? "   0 또는 /q : 덮기" : "   0 또는 /q : 대화방"}
      </div>
      {exitErr && <div className="sys">{EXIT_FAILED}</div>}
      <Prompt onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}
