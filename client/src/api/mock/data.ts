// mock 전용 표시 데이터. 화면에 이미 공개되는 것만 둔다.
// - 대화명: content/characters/*.yaml 의 handle
// - 대사: content/fallback/act1.yaml 의 default 줄 중 버릇 단서(※ 등)가 없는 것
// 본명, 숨기는 것, 진상, 규칙 작성자 같은 비공개 정보는 넣지 않는다 (privacy.test.ts에서 검사).
// content/ 파일을 직접 읽지 않는다. 번들에 content가 섞이지 않게 하기 위해서다.

export const MOCK_START_CLOCK = "1999-12-27T23:00:00";
export const MOCK_ROOM_ID = "room3";

/** 23:00 대화방에 이미 있는 사람 (content/acts/act1.yaml presence) */
export const MOCK_PRESENT = ["0000", "별사탕"] as const;

export const MOCK_LINES: Record<(typeof MOCK_PRESENT)[number], readonly string[]> = {
  "0000": ["공지 정리 중임. 나중에."],
  별사탕: ["ㅋㅋ 그쳐그쳐^^", "앗 잠깐만용 정신없당ㅠ"],
};
