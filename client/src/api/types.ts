// shared/openapi.json에서 생성한 타입(schema.d.ts)의 별칭만 둔다.
// 여기에 API 타입을 손으로 새로 정의하지 않는다 (CLAUDE.md 코드 스타일).
import type { components } from "./schema";

type S = components["schemas"];

export type SessionState = S["SessionState"];
export type SessionStatePatch = S["SessionStatePatch"];
export type Screen = SessionState["screen"];
export type RoomView = S["RoomView"];
export type LineView = S["LineView"];
export type SaveSessionResponse = S["SaveSessionResponse"];
export type RestoreSessionRequest = S["RestoreSessionRequest"];
export type CreateSessionRequest = S["CreateSessionRequest"];
export type CreateSessionResponse = S["CreateSessionResponse"];
export type ActionResult = S["ActionResult"];
export type AdvanceResponse = S["AdvanceResponse"];
export type SendMessageRequest = S["SendMessageRequest"];
export type SseEvent = S["SseEvent"];
export type ErrorBody = S["ErrorBody"];
export type LetterView = S["LetterView"];
export type HomepagePage = S["HomepagePage"];
export type BbsSearchResponse = S["BbsSearchResponse"];
export type PostSummary = S["PostSummary"];
export type PostView = S["PostView"];
export type ServerLogView = S["ServerLogView"];
export type LogView = S["LogView"];

export type SignupAction = S["SignupAction"];
export type MoveAction = S["MoveAction"];
export type CommandAction = S["CommandAction"];

/** POST /actions 요청 본문 (판별 유니온) */
export type GameAction =
  | S["SignupAction"]
  | S["ReadPostAction"]
  | S["OpenLogAction"]
  | S["ListLogsAction"]
  | S["SendNoteAction"]
  | S["ChangeHandleAction"]
  | S["MoveAction"]
  | S["CommandAction"]
  | S["MediaAction"]
  | S["PasswordAction"]
  | S["RuleNoteAction"]
  | S["AccuseAction"]
  | S["SignGuestbookAction"]
  | S["InputTraceAction"]
  | S["ViewServerLogsAction"]
  | S["LetterEditAction"];

/** 명세의 screen enum 전체. 화면 라우터가 빠짐없이 다루는지 테스트에서 쓴다. */
export const SCREENS = [
  "member_check",
  "modem",
  "main_menu",
  "club",
  "chat_room",
  "bbs",
  "archive",
  "homepage",
  "letter",
  "rule_note",
  "room_vhs",
  "offline",
  "ending",
] as const satisfies readonly Screen[];
export type RuleNoteEntry = S["RuleNoteEntry"];
export type ChoiceRequest = S["ChoiceRequest"];
export type ChoiceResponse = S["ChoiceResponse"];
