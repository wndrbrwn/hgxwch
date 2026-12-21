// mock 전용 표시 데이터. 화면에 이미 공개되는 것만 둔다.
// - 대화명: content/characters/*.yaml 의 handle
// - 대사: content/fallback/act1.yaml 의 default 줄 중 버릇 단서(※ 등)가 없는 것
// 본명, 숨기는 것, 진상, 규칙 작성자 같은 비공개 정보는 넣지 않는다 (privacy.test.ts에서 검사).
// content/ 파일을 직접 읽지 않는다. 번들에 content가 섞이지 않게 하기 위해서다.

import type { LetterView, PostView } from "../types";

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

// 홈페이지 임시 페이지 (mock 전용). 실제 내용은 서버와 content가 정한다.
export const MOCK_HOMEPAGE: Record<string, string> = {
  hp_index: "<center><img src=\"/assets/homepage/star.gif\" alt=\"*\"> <font color=\"#c0c0c0\" size=\"5\">~galaxy</font> <img src=\"/assets/homepage/star.gif\" alt=\"*\"><br>최근 업데이트 12/21<br><bgsound src=\"bgm.mid\" loop=\"-1\"><hr></center><p><a href=\"hp:hp_profile\">프로필</a> <a href=\"hp:hp_video\">영상</a> <a href=\"hp:hp_guestbook\">방명록</a> <a href=\"hp:hp_diary\">일기</a></p><p><a href=\"hp:hp_photo\">사진</a> <a href=\"hp:hp_links\">링크</a> <a href=\"hp:hp_notice\">공지</a> <a href=\"hp:hp_board\">글모음</a> <a href=\"hp:hp_counter\">방문자</a></p><center><img src=\"/assets/homepage/star.gif\" alt=\"*\"></center>",
  hp_profile: "<p>직업: 교정<br>좋아하는 것: 정확한 문장<br>싫어하는 것: 대답 없는 것</p><a href=\"hp:hp_index\">처음으로</a>",
  hp_video: "<p>동생 방</p><p>(영상은 준비 중입니다)</p><a href=\"hp:hp_index\">처음으로</a>",
  hp_guestbook: "<a href=\"hp:hp_index\">처음으로</a> <a href=\"hp:hp_guestbook_2\">이전 글</a><center>방명록 (1/2)</center><table border=\"1\" width=\"100%\"><tr><th>이름</th><th>날짜</th><th>글</th></tr><tr><td>별사탕</td><td>12/26</td><td>왔다 갑니당~ 홈피 이뿌당</td></tr><tr><td>은하수</td><td>12/26</td><td>-&gt; \"갑니당\"이 아니라 \"갑니다\". \"이뿌당\"은 \"예쁘다\". 고맙습니다.</td></tr><tr><td>출근중</td><td>12/24</td><td>방명록이 깔끔하오. 필히 자주 들르겠소.</td></tr><tr><td>은하수</td><td>12/24</td><td>-&gt; \"필히\"는 맞습니다. 들러 주세요.</td></tr><tr><td>브릿팝</td><td>12/22</td><td>bgm 안 나와요</td></tr><tr><td>은하수</td><td>12/22</td><td>-&gt; 압니다.</td></tr></table>",
  hp_guestbook_2: "<a href=\"hp:hp_index\">처음으로</a> <a href=\"hp:hp_guestbook\">최근 글</a><center>방명록 (2/2)</center><table border=\"1\" width=\"100%\"><tr><th>이름</th><th>날짜</th><th>글</th></tr><tr><td>파란하늘</td><td>12/09</td><td>방명록 1등은 아니지만 왔다 갑니다 ^^;</td></tr><tr><td>은하수</td><td>12/09</td><td>-&gt; 틀린 곳이 없습니다.</td></tr><tr><td>별사탕</td><td>12/15</td><td>언니 번개 나오실꺼죠?</td></tr><tr><td>은하수</td><td>12/15</td><td>-&gt; \"나오실꺼죠\"가 아니라 \"나오실 거죠\".</td></tr></table>",
  hp_diary: "<p>12/20 맑음. 글을 고쳤다.</p><a href=\"hp:hp_index\">처음으로</a>",
  hp_photo: "<p>사진 없음</p><a href=\"hp:hp_index\">처음으로</a>",
  hp_links: "<a href=\"hp:hp_index\">처음으로</a><p><a href=\"hp:hp_notice\">공지</a> <a href=\"hp:hp_board\">글모음</a> <a href=\"hp:hp_secret\">???</a></p>",
  hp_notice: "<p>공지: 방명록 맞춤법은 제가 고칩니다.</p><a href=\"hp:hp_index\">처음으로</a>",
  hp_board: "<p>쓴 글 모음 (준비 중)</p><a href=\"hp:hp_index\">처음으로</a>",
  hp_secret: "<p>1998-01-25<br>일곱 집을 찾아갔다. 전부 모른다고 했다.</p><a href=\"hp:hp_index\">처음으로</a>",
  hp_counter: "<center>방문자 000412</center><a href=\"hp:hp_index\">처음으로</a>",
};

/** 게시판 임시 글 (mock 전용). 실제 글은 서버가 content/bbs에서 읽는다. */
export const MOCK_POSTS: readonly PostView[] = [
  { id: "mock_p1", board: "자유게시판", handle: "별사탕", date: "1999-12-26 22:10", title: "다들 크리스마스 잘 보냈어용?", body: "전 집에만 있었어용ㅠ" },
  { id: "mock_p2", board: "자유게시판", handle: "0000", date: "1999-12-27 01:05", title: "Y2K 대비 정리", body: "정리 중임. 나중에." },
];

// 새벽세시 자료실 파일 목록 (날짜순, 일상 로그 log_f_ 섞임). 실제 목록은 서버가 content에서 만든다
export const MOCK_LOG_IDS: readonly string[] = [
  "log_971118",
  "log_971219_notice",
  "log_971220",
  "log_971221_0115",
  "log_971221_0222",
  "log_f_980305",
  "log_991222_v0",
  "log_991223_0412",
];

/** 서버 로그 달 목록 (mock 전용 임시 숫자). act3.yaml server_gap대로 1997년 12월은 넣지 않는다. */
export const MOCK_SERVER_LOG_MONTHS: { month: string; connections: number }[] = [
  { month: "1997-10", connections: 412 },
  { month: "1997-11", connections: 398 },
  { month: "1998-01", connections: 351 },
  { month: "1998-02", connections: 377 },
];
