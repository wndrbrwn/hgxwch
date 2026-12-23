// 은하수 홈페이지 창(누리 탐색기)에 보이는 문구. 페이지 본문은 서버(content/)가 준다. 다른 언어판을 만들 때 이 파일을 옮긴다.

export const WINDOW_TITLE = "~galaxy 홈페이지 - 누리 탐색기";
export const TOOL = { back: "← 이전", reload: "새로 고침", home: "처음" } as const;
export const address = (page: string): string => `주소  GO HOME ~galaxy/${page}`;
export const LOCKED = "잠긴 페이지입니다.";
/** 잠긴 페이지에서 처음 페이지로 돌아가는 명령 */
export const TO_INDEX = "/뒤로";
export const ASK_PASSWORD = `비밀번호를 입력하세요. (${TO_INDEX} : 처음으로)`;
export const NOT_FOUND = "페이지를 찾을 수 없습니다.";
export const STATUS = { loading: "연결하는 중...", error: "오류", done: "완료" } as const;
export const nthPage = (n: number): string => `${n}번째 쪽`;
export const LINK_HINT = "번호 : 링크 이동 / ";
export const LEAVE = "0 또는 /나가기 : 나가기";
/** 방명록 쪽에서 글을 남기는 명령 */
export const SIGN = "글쓰기";
export const SIGN_HINT = `${SIGN} : 방명록에 남기기`;
export const SIGN_LABEL = "글 > ";
export const SIGNED = "글이 등록되었습니다.";
export const NOT_SIGNED = "등록되지 않았습니다. 글은 하루에 한 번이며, 연락처와 욕설은 적을 수 없습니다.";
export const PLAY = "재생";
export const STOP = "정지";
export const fileMissing = (file: string): string => `${file} 파일을 찾을 수 없습니다.`;
