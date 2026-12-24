// 자료실에 보이는 문구. 파일 이름과 명령 이름도 여기 둔다. 다른 언어판을 만들 때 이 파일을 옮긴다.
// 글 파일의 내용은 game/textFiles.ts.

export const TITLE = "자료실";
export const LIST_TITLE = "자료실 ─ 별빛통신 공유 파일";
export const COLUMNS = { name: "번호 파일", kind: "종류", size: "크기", time: "받기" } as const;

/** 파일 id → 목록에 적히는 이름 */
export const FILE_NAME = { wav_london: "런던.wav", photo_a3: "사진.jpg", vhs_room: "동생방.avi", mod222: "222.MOD" } as const;
export const KIND: Readonly<Record<string, string>> = { wav_london: "소리", photo_a3: "그림", vhs_room: "동영상", mod222: "음악" };
export const TEXT_KIND = "글";
export const VERB = {
  listen: "미리듣기",
  play: "재생",
  reverse: "거꾸로",
  download: "다운로드",
  view: "보기",
  zoom: "확대",
  zoomBack: "뒤쪽 확대",
  previewVideo: "미리보기",
} as const;
export const seconds = (n: number): string => `${n}초`;
export const minutes = (n: number): string => `${n}분`;
export const READ_ONLY = "보기 전용";
export const NEEDS_PASSWORD = "비밀번호";
export const uploadedBy = (file: string, by: string): string => `${file}  올린이 ${by}`;
export const VOICEMAIL = ["[ 음성사서함 ] 저장된 메시지 1건", "원하시는 번호를 누르세요."] as const;
export const voicemailKey = (key: string, label: string): string => `${key}번 : ${label}`;
export const receiving = (file: string): string => `ZMODEM 받는 중 : ${file}`;
export const TAPE_DONE = "메시지가 끝났습니다. 다른 번호를 누르세요.";
export const TAPE_LABEL = "소리 모양. 잡고 밀면 들린다";

// ---- 내려받기 진행 줄
export const DOWNLOAD_DONE = "  받기 끝";
export const downloadRate = (kbps: string, left: string): string => `  ${kbps}KB/s  남은 시간 ${left}`;
export const MARK = { failed: " (끊김)", done: " (받음)" } as const;
export const markReceiving = (pct: number): string => ` (받는 중 ${pct}%)`;

/** 음악 미리듣기 줄. at·of는 mm:ss, bar는 지나간 만큼 찬 칸 */
export const playingRow = (file: string, at: string, of: string, bar: string): string => `▶ ${file}  ${at} / ${of}  ${bar}`;

export const PHOTO = "사진";
