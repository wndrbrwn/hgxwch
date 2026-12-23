// PC방(오프라인 장면)에 보이는 문구와, 거기서 치는 명령어. 다른 언어판을 만들 때 이 파일을 옮긴다.
import { MEMO, MEMO_TITLE } from "./memo";

/** 장면 id → 화면 위에 적히는 장소 */
export const PLACES: Readonly<Record<string, string>> = { sc_pcbang: "신촌 사거리 PC방", sc_home: "집" };
export const LABEL = { lights: "형광등", laptop: "노트북", still: "정지 화면", pcbang: "PC방", myRoom: "내 방", notebook: "수첩", hallway: "현관", printout: "프린터 용지" } as const;
export const timeLeft = (hms: string): string => `남은 시간 ${hms}`;

/** 서버가 알아듣는 명령 값 (server TALK_COMMAND). 화면 문구가 아니므로 언어가 바뀌어도 이 값을 보낸다 */
export const TALK_COMMAND = "/말걸기";

export const ZOOM = "확대";
export const RULES = "/규칙";
export const LETTERS_BOX = "/편지";
export const COUNTER = "/카운터";
export type PcbangCommand = "memo" | "zoom" | "rule_note" | "letter" | "counter";
const COMMANDS: Readonly<Record<string, PcbangCommand>> = {
  [ZOOM]: "zoom",
  [`/${ZOOM}`]: "zoom",
  [MEMO]: "memo",
  [RULES]: "rule_note",
  [LETTERS_BOX]: "letter",
  [COUNTER]: "counter",
  [TALK_COMMAND]: "counter",
};
export const pcbangCommand = (t: string): PcbangCommand | null => (Object.hasOwn(COMMANDS, t) ? COMMANDS[t]! : null);

/** 여기서는 듣지 않는 통신 명령. 소리 내어 한 말로 보내지 않는다 */
export const isStrayCommand = (t: string): boolean => /^\/\S/.test(t);
export const NOT_HERE = "여기서는 쓸 수 없는 명령입니다.";

export const ZOOM_HINT = `[ ${ZOOM} : 모서리를 자세히 본다 ]`;
export const RULES_HINT = `${RULES} : 규칙 노트`;
export const LETTERS_HINT = `${LETTERS_BOX} : 편지함`;
export const MEMO_HINT = `${MEMO} : ${MEMO_TITLE}`;
export const COUNTER_HINT = `${COUNTER} : 카운터에 말 걸기`;
export const ZOOM_FOUND = "모서리에 작은 숫자가 적혀 있다.";
export const ZOOM_NOTHING = "더 보이는 것이 없다.";

export const RINGING = "신호가 간다.";
export const PHONE_HELLO = "…여보세요?";
export const NOT_PICKED_UP = "아직 받지 않았다.";
export const ASK_SEVEN = "받는 사람 일곱 명의 대화명을 적어 주십시오.";
export const ASK_HANDLE = "대화명을 적어 주십시오.";
export const WRITTEN_ALREADY = "이미 적은 사람입니다.";
export const recipientsLine = (have: readonly string[], need: number): string => `${have.length}/${need}${have.length ? ` : ${have.join(", ")}` : ""}`;
export const CHOOSE_PROMPT = "선택 > ";
/** 빈자리 모니터에 스스로 쳐지는 말 (act4 ev_arrive screen_insert) */
export const EMPTY_SEAT_TEXT = "회사에서 잠깐 들어왔소.";
export const AISLE = "PC방 통로";
export const SKIP = "스페이스 : 건너뛰기";
