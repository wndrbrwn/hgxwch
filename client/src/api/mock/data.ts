// mock 전용 표시 데이터. 화면에 이미 공개되는 것만 둔다.
// - 대화명: content/characters/*.yaml 의 handle
// - 대사: content/fallback/act1.yaml 의 default 줄 중 버릇 단서(※ 등)가 없는 것
// 본명, 숨기는 것, 진상, 규칙 작성자 같은 비공개 정보는 넣지 않는다 (privacy.test.ts에서 검사).
// content/ 파일을 직접 읽지 않는다. 번들에 content가 섞이지 않게 하기 위해서다.

import type { LetterView } from "../types";

export const MOCK_START_CLOCK = "1999-12-27T23:00:00";
export const MOCK_ROOM_ID = "room3";

/** 23:00 대화방에 이미 있는 사람 (content/acts/act1.yaml presence) */
export const MOCK_PRESENT = ["0000", "별사탕"] as const;

export const MOCK_LINES: Record<(typeof MOCK_PRESENT)[number], readonly string[]> = {
  "0000": ["공지 정리 중임. 나중에."],
  별사탕: ["ㅋㅋ 그쳐그쳐^^", "앗 잠깐만용 정신없당ㅠ"],
};

/** 받은 편지 v1. 화면에 공개되는 문안만 둔다 (규칙의 작성자·출처·버릇은 넣지 않는다). */
export const MOCK_LETTERS: Record<string, LetterView> = {
  v1: {
    version: "v1",
    from_handle: "HGXWCH",
    received_at: "1999-12-28T00:00",
    corruption: 0,
    header:
      "이 편지는 영국에서 최초로 시작되어 일 년에 한 바퀴씩 세계를 돌며 받는 사람에게 행운을 주었습니다. 이제 이 편지는 당신에게 왔습니다.\n\n이 편지의 규칙은 바뀌지 않습니다. 아래 사항을 지키는 한, 당신은 안전합니다.",
    lines: [
      { no: 1, text: "이 편지는 96시간 안에 당신을 떠나야 합니다. 행운이 필요한 7명에게 보내십시오. 7명보다 많이 보내지 마십시오.", struck: false },
      { no: 2, text: "이 편지를 버리거나, 찢거나, 낙서하지 마십시요.", struck: false },
      { no: 3, text: "새벽 2시 22분 이후에 입장한 사람에게는 답하지 마십시오. 당신이 아는 대화명이어도 마찬가지입니다.", struck: false },
    ],
    footer: "보내면 7년의 행운이, 보내지 않으면 3년의 불행이 있을 것입니다.",
  },
};
