// 대화방에 보이는 문구와, 대화방에서 치는 명령어. 다른 언어판을 만들 때 이 파일을 옮긴다.
import type { Screen } from "../api/types";
import { isExit } from "./commands";
import { MEMO } from "./memo";

export const roomTitle = (count: number): string => `[대화방 3] 새벽 수다방 (${count}명)`;
export const typingLine = (names: readonly string[]): string => `${names.join(", ")}님이 입력 중…`;
export const whisperFrom = (handle: string): string => `[${handle}님의 귓속말]`;
export const whisperTo = (handle: string): string => `[${handle}님께 귓속말]`;
export const noteLine = (handle: string, text: string): string => `┌ 쪽지 (${handle}) ┐ ${text}`;

export const NOTHING_SAVED = "*** 열 수 있는 로그가 없습니다 ***";
/** 모르는 명령. 대화로 보내지 않고 알려만 준다 */
export const UNKNOWN_COMMAND = "*** 없는 명령입니다. 도움말은 /? ***";
export const HANDLE_REFUSED = "*** 대화명을 바꿀 수 없습니다 ***";
export const handleChanged = (handle: string): string => `*** 대화명이 ${handle}(으)로 바뀌었습니다 ***`;
export const HANDLE_HELP = "대화명 바꾸기 : /대화명 새대화명 (띄어쓰기 없이 12자까지, ★ 은 ㅁ 을 치고 한자 키)";
export const WHISPER_HELP = "귓속말 : /w 대화명 할 말";

/** 대화방 위쪽 안내. 각 명령은 눌러도 된다. fresh가 있으면 아직 펴 보지 않은 쪽지·편지 수를 붙인다 */
export const ROOM_HINT_ITEMS: readonly { input: string; label: string; fresh?: { of: "notes" | "letters"; label: (unread: number) => string } }[] = [
  { input: "/?", label: "도움말 /?" },
  { input: "/편지", label: "편지 /편지", fresh: { of: "letters", label: (n) => `편지 /편지 (새 ${n})` } },
  { input: "/규칙", label: "규칙 /규칙" },
  { input: "/쪽지", label: "쪽지 /쪽지", fresh: { of: "notes", label: (n) => `쪽지 /쪽지 (새 ${n})` } },
  { input: "/q", label: "나가기 /q" },
];
export const ROOM_HINT = "※ " + ROOM_HINT_ITEMS.map((h) => h.label).join("   ");

export const ROOM_HELP: readonly string[] = [
  "──── 대화방 명령어 ────",
  "/w 대화명 말  귓속말",
  "/편지        받은 편지 다시 읽기",
  "/규칙        규칙 노트 (진짜인지, 누가 썼는지 적기)",
  "/쪽지        쪽지함 (읽기, 지우기)",
  "/할일        적어 둔 할 일 보기",
  "/대화명 이름 대화명 바꾸기",
  "/저장로그    저장한 로그 보기",
  "/나가기, /q  대화방 나가기",
  "PgUp, PgDn   지난 대화 보기",
  "위아래 키    앞서 친 말 다시 부르기",
];

/** 서버가 알아듣는 명령 값 (1막 ev_saved_typo_log). 화면 문구가 아니므로 언어가 바뀌어도 이 값을 보낸다 */
const SAVED_LOG = "/저장로그";

/** 친 명령이 하는 일. server는 서버로 보낼 값 */
export type RoomCommand = { kind: "move"; to: Screen } | { kind: "notes" } | { kind: "help" } | { kind: "memo" } | { kind: "server"; value: string };
const COMMANDS: Readonly<Record<string, RoomCommand>> = {
  "/편지": { kind: "move", to: "letter" },
  "/규칙": { kind: "move", to: "rule_note" },
  "/쪽지": { kind: "notes" },
  "/쪽지함": { kind: "notes" },
  [MEMO]: { kind: "memo" },
  "/?": { kind: "help" },
  "/도움": { kind: "help" },
  "/도움말": { kind: "help" },
  "/저장로그": { kind: "server", value: SAVED_LOG },
};
export function roomCommand(t: string): RoomCommand | null {
  if (t.startsWith("/") && isExit(t)) return { kind: "move", to: "club" }; // "0"은 대화방에서 그냥 말이다
  return Object.hasOwn(COMMANDS, t) ? COMMANDS[t]! : null;
}

/** 귓속말: "/w 대화명 할 말" (또는 /귓). 대화명은 띄어쓰기 없이 */
export function parseWhisper(t: string): { to: string; text: string } | null {
  const m = /^\/(?:w|ㅈ|귓|귓속말)\s+(\S+)\s+(.+)$/i.exec(t.trim());
  return m ? { to: m[1]!, text: m[2]!.trim() } : null;
}

/** 귓속말을 하려다 만 입력 ("/귓 별사탕"). 대화로 새어 나가면 안 된다. \b는 한글 뒤에서 맞지 않아 쓰지 않는다 */
export const isWhisperTry = (t: string): boolean => /^\/(?:w|ㅈ|귓|귓속말)(?:\s|$)/i.test(t.trim());

/** 대화명 바꾸기: "/대화명 새대화명" (또는 /nick). 띄어쓰기 없이 12자까지. 규칙 판정(★)은 서버가 한다 */
export const HANDLE_MAX = 12;
export function parseHandleChange(t: string): string | null | undefined {
  const m = /^\/(?:대화명|nick)(?:\s+(.*))?$/i.exec(t.trim());
  if (!m) return undefined; // 대화명 명령이 아니다
  const h = (m[1] ?? "").trim();
  return h && !/\s/.test(h) && [...h].length <= HANDLE_MAX ? h : null; // null: 형식이 틀렸다
}
