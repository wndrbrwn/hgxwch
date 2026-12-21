// 규칙 노트의 순수 로직: 명령어 해석과 버전 비교. 화면과 분리해 테스트한다.
import type { LetterView, RuleNoteEntry } from "../api/types";

export type NoteEntry = RuleNoteEntry;

const STATUS: Record<string, "real" | "fake" | "unknown"> = { 진짜: "real", 가짜: "fake", 모름: "unknown" };
export const STATUS_LABEL = { real: "진짜", fake: "가짜", unknown: "모름" } as const;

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
  const st = key ? STATUS[key] : undefined;
  if (st && rest === undefined) return { ...base, status: st };
  if (key === "작성자" && rest) return { ...base, author_guess: rest === "없음" ? "none" : rest.slice(0, 20) };
  if (key === "메모" && rest) return { ...base, memo: rest.slice(0, 100) };
  return null;
}

/** 4막 지목 명령 "번호 지목 대화명|없음". 이미 지목한 규칙이나 모르는 번호는 이유를 돌려준다. 판정은 서버 몫이다. */
export function parseAccuse(
  text: string,
  known: readonly number[],
  notes: readonly NoteEntry[],
): { rule_no: number; accused_handle: string } | { error: string } | null {
  const m = /^(\d{1,2})\s+지목\s+(\S{1,20})$/.exec(text.trim());
  if (!m) return null;
  const no = Number(m[1]);
  if (!known.includes(no)) return { error: "없는 규칙 번호입니다." };
  if (notes.find((n) => n.rule_no === no)?.accused) return { error: "이미 지목한 규칙입니다." };
  return { rule_no: no, accused_handle: m[2] === "없음" ? "none" : m[2]! };
}

/** 이전 편지와 비교해 바뀐 줄을 설명한다. 번호가 빈 줄(text 없음)이었다가 채워진 것도 잡는다. */
export function diffLetters(prev: LetterView, next: LetterView): string[] {
  const out: string[] = [];
  const before = new Map(prev.lines.map((l) => [l.no, l]));
  for (const l of next.lines) {
    const old = before.get(l.no);
    if (!old) out.push(`${l.no}번 생김`);
    else if ((old.text ?? "") !== (l.text ?? "")) out.push(old.text ? `${l.no}번 문장이 바뀜` : `${l.no}번 채워짐`);
    else if (!old.struck && l.struck) out.push(`${l.no}번 지워짐`);
  }
  const after = new Set(next.lines.map((l) => l.no));
  for (const l of prev.lines) if (!after.has(l.no)) out.push(`${l.no}번 사라짐`);
  return out;
}
