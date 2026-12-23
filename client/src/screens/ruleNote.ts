// 규칙 노트의 순수 로직: 명령어 해석과 버전 비교. 화면과 분리해 테스트한다.
import type { LetterView, RuleNoteEntry } from "../api/types";
import { ACCUSED_ALREADY, diffAdded, diffChanged, diffFilled, diffGone, diffStruck, handleOf, NO_RULE, statusOf, verbOf } from "../text/ruleNote";

export type NoteEntry = RuleNoteEntry;

/**
 * "3 가짜", "3 작성자 별사탕", "3 작성자 없음", "3 메모 글자" 를 해석한다.
 * 규칙 번호가 목록에 없거나 형식이 맞지 않으면 null. 기존 항목의 나머지 값은 그대로 둔다.
 */
export function applyNoteCommand(text: string, known: readonly number[], notes: readonly NoteEntry[]): NoteEntry | null {
  const m = /^(\d{1,2})\s+(\S+)(?:\s+(.+))?$/.exec(text.trim());
  if (!m) return null;
  const no = Number(m[1]);
  if (!known.includes(no)) return null;
  const base: NoteEntry = { status: "unknown" as const, author_guess: null, memo: "", accused: false, ...notes.find((n) => n.rule_no === no), rule_no: no };
  const [, , key, rest] = m;
  const st = key ? statusOf(key) : null;
  const verb = key ? verbOf(key) : null;
  if (st && rest === undefined) return { ...base, status: st };
  if (verb === "author" && rest) return { ...base, author_guess: handleOf(rest).slice(0, 20) };
  if (verb === "memo" && rest) return { ...base, memo: rest.slice(0, 100) };
  return null;
}

/** 4막 지목 명령 "번호 지목 대화명|없음". 이미 지목한 규칙이나 모르는 번호는 이유를 돌려준다. 판정은 서버 몫이다. */
export function parseAccuse(
  text: string,
  known: readonly number[],
  notes: readonly NoteEntry[],
): { rule_no: number; accused_handle: string } | { error: string } | null {
  const m = /^(\d{1,2})\s+(\S+)\s+(\S{1,20})$/.exec(text.trim());
  if (!m || verbOf(m[2]!) !== "accuse") return null;
  const no = Number(m[1]);
  if (!known.includes(no)) return { error: NO_RULE };
  if (notes.find((n) => n.rule_no === no)?.accused) return { error: ACCUSED_ALREADY };
  return { rule_no: no, accused_handle: handleOf(m[3]!) };
}

/** 이전 편지와 비교해 바뀐 줄을 설명한다. 번호가 빈 줄(text 없음)이었다가 채워진 것도 잡는다. */
export function diffLetters(prev: LetterView, next: LetterView): string[] {
  const out: string[] = [];
  const before = new Map(prev.lines.map((l) => [l.no, l]));
  for (const l of next.lines) {
    const old = before.get(l.no);
    if (!old) out.push(diffAdded(l.no));
    else if ((old.text ?? "") !== (l.text ?? "")) out.push(old.text ? diffChanged(l.no) : diffFilled(l.no));
    else if (!old.struck && l.struck) out.push(diffStruck(l.no));
  }
  const after = new Set(next.lines.map((l) => l.no));
  for (const l of prev.lines) if (!after.has(l.no)) out.push(diffGone(l.no));
  return out;
}
