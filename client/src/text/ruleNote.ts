// 규칙 노트에 보이는 문구와, 거기서 치는 낱말. 다른 언어판을 만들 때 이 파일을 옮긴다.
type Status = "real" | "fake" | "unknown";

export const STATUS_LABEL: Readonly<Record<Status, string>> = { real: "진짜", fake: "가짜", unknown: "모름" };
export const STATUSES: readonly Status[] = ["real", "fake", "unknown"];
export const statusOf = (word: string): Status | null => STATUSES.find((s) => STATUS_LABEL[s] === word) ?? null;

/** "번호 낱말 값"에서 가운데 낱말 */
const AUTHOR = "작성자";
const MEMO = "메모";
const ACCUSE = "지목";
export type NoteVerb = "author" | "memo" | "accuse";
const VERBS: Readonly<Record<string, NoteVerb>> = { [AUTHOR]: "author", [MEMO]: "memo", [ACCUSE]: "accuse" };
export const verbOf = (word: string): NoteVerb | null => (Object.hasOwn(VERBS, word) ? VERBS[word]! : null);

/** 아무도 쓰지 않았다고 적는 낱말. 서버에는 "none"으로 보낸다 */
const NOBODY = "없음";
export const handleOf = (word: string): string => (word === NOBODY ? "none" : word);
export const wordOf = (handle: string): string => (handle === "none" ? NOBODY : handle);

export const statusInput = (no: number, s: Status): string => `${no} ${STATUS_LABEL[s]}`;
export const authorInput = (no: number, handle: string): string => `${no} ${AUTHOR} ${wordOf(handle)}`;
export const accuseInput = (no: number, handle: string): string => `${no} ${ACCUSE} ${wordOf(handle)}`;

export const COMPARE = "/비교";
export const CLUES = "/단서";
export const isClues = (t: string): boolean => t === CLUES || t === "단서";

export const TITLE = "[규칙 노트]";
/** 아직 아무것도 적지 않은 노트 맨 위. 무엇을 적는 노트인지만 말한다 */
export const BLANK_NOTE = "이 규칙은 진짜일까. 누가 썼을까. 짐작 가는 대로 적어 둔다.\n틀려도 언제든 고쳐 적을 수 있다.";
export const LOADING = "불러오는 중...";
export const NO_LETTERS = "받은 편지가 없습니다.";
export const NO_RULE = "없는 규칙 번호입니다.";
export const ACCUSED_ALREADY = "이미 지목한 규칙입니다.";
export const ONE_LETTER = "비교할 편지가 하나뿐입니다.";
export const BAD_FORM = "형식: 번호 진짜|가짜|모름 / 번호 작성자 대화명|없음 / 번호 메모 글";
export const accusedLine = (no: number): string => `${no}번 규칙을 지목했습니다.`;

export const diffAdded = (no: number): string => `${no}번 생김`;
export const diffChanged = (no: number): string => `${no}번 문장이 바뀜`;
export const diffFilled = (no: number): string => `${no}번 채워짐`;
export const diffStruck = (no: number): string => `${no}번 지워짐`;
export const diffGone = (no: number): string => `${no}번 사라짐`;
export const diffLine = (from: string, to: string, changes: readonly string[]): string => `${from} → ${to} : ${changes.length ? changes.join(", ") : "달라진 곳 없음"}`;

export const ruleLine = (r: { no: number; text: string; status: Status; author: string | null; accused: boolean; memo: string }): string =>
  `${r.no}. ${r.text} [${STATUS_LABEL[r.status]}] 작성자:${r.author ? wordOf(r.author) : "-"}${r.accused ? " (지목함)" : ""}${r.memo ? ` / ${r.memo}` : ""}`;

export const KNOWN = "알게 된 것";
/** 규칙을 적다가 새로 알게 된 것 */
export const foundLine = (name: string): string => `※ 알게 된 것 : ${name}`;
export const KNOWN_HEAD = `──── ${KNOWN} ────`;
export const KNOWN_NONE = "아직 없습니다.";

export const PICKED = "고른 규칙";
export const pickedNo = (no: number): string => `${no}번`;
export const WHO_WROTE = "누가 썼나";
export const suspectLabel = (handle: string): string => (handle === "none" ? "아무도 아님" : handle);
export const ACCUSE_BUTTON = "[ 지목한다 ]";
export const PICK_HINT = "규칙을 누르면\n여기서 고를 수\n있습니다.";
export const FORM_HINT = "번호 진짜|가짜|모름 · 번호 작성자 대화명|없음 · 번호 메모 글";
export const COMPARE_HINT = `${COMPARE} : 지난 편지와 비교`;
export const cluesHint = (count: number): string => `${CLUES} : ${KNOWN} (${count})`;
export const COVER_HINT = "0 또는 /q : 덮기";
export const TO_ROOM_HINT = "0 또는 /q : 대화방";
export const ACCUSE_HINT = "번호 지목 대화명|없음 (규칙마다 한 번)";
