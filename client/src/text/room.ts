// 방에서 물건을 만질 때 보이는 이름과 혼잣말, 조작 안내. 다른 언어판을 만들 때 이 파일을 옮긴다.
// 말은 주인공의 짧은 혼잣말이다. 감정이나 이상한 일을 설명하지 않는다 (CLAUDE.md 원칙 6).

/** 할 일 종이에 적힌 줄 */
export const CHORE = { boiler: "보일러", lock: "문 잠그기", curtain: "커튼", ramen: "컵라면", extra: "문 열어 주기" } as const;

/** 가까이 갔을 때 보이는 이름 */
export const DO = {
  sit: "앉기",
  phone: "수화기 들기",
  memo: "할 일",
  calendar: "달력",
  curtainOpen: "커튼 걷기",
  curtainClose: "커튼 치기",
  write: "손가락으로 쓰기",
  wipe: "문지르기",
  books: "책꽂이",
  tapeStop: "멈춤",
  tapePlay: "테이프 틀기",
  cassette: "카세트",
  radio: "라디오",
  radioOn: "라디오 켜기",
  radioOff: "라디오 끄기",
  doorOpen: "문 열기",
  doorClose: "문 닫기",
  doorLock: "문 잠그기",
  boilerOff: "보일러 끄기",
  boilerOn: "보일러 켜기",
  lightOff: "불 끄기",
  lightOn: "불 켜기",
  boil: "물 올리기",
  pour: "물 붓기",
  pot: "커피포트",
  ramen: "컵라면",
  eat: "먹기",
  emptyCup: "빈 컵",
  lie: "눕기",
  bedding: "이부자리",
  wardrobe: "옷장",
  wall: "벽",
  poster: "포스터",
  ceiling: "천장",
  mark: "한 문제 풀기",
  sheet: "답안지",
} as const;

/** 만졌을 때의 혼잣말 */
export const SAY = {
  boiler: ["엄마가 11도로 해 놨다."],
  shoes: ["구두다."],
  wiped: ["문질렀다.", "하나는 안 지워진다."],
  passerby: ["누가 지나간다."],
  knocked: ["아무도 없다.", "신발은 두 켤레다."],
  relocked: ["잠갔는데."],
  ajar: ["엄마가 열어 봤나."],
  doorOpened: ["엄마는 잔다.", "신발장에 신발이 두 켤레 있다."],
  locked: ["잠갔다."],
  lineOnline: ["치이이이이.", "내가 접속해 있는 소리다."],
  dialTone: ["뚜─."],
  batteries: ["이불 밑에 리모컨이 있다.", "건전지 두 개를 뺐다."],
  lightsOut: ["불을 껐다."],
  tapeOn: ["쌤 곡."],
  boiling: ["커피포트에 물을 올렸다."],
  poured: ["부었다. 3분."],
  ate: ["조금 불었다.", "국물까지 마셨다."],
  deadLine: ["아무 소리도 안 난다.", "선은 꽂혀 있다."],
  deadOnline: ["아무 소리도 안 난다.", "화면은 아직 접속 중이다."],
  december97: ["12월.", "21일에 동그라미가 쳐져 있다."],
  december99: ["원서 접수가 28일부터다."],
  books: ["수리탐구 II는 재작년 거다.", "앨범은 맨 끝에 꽂혀 있다."],
  noBattery: ["쌤 곡. 볼펜 글씨다.", "건전지가 없다. 리모컨에 빼 썼다."],
  radioDead: ["안 켜진다.", "건전지는 리모컨에 있다."],
  zipper: ["지퍼가 열려 있다.", "올렸다."],
  jacket: ["고3 때 입던 잠바가 아직 있다."],
  poster: ["천문대에서 받은 거다.", "간 적은 없다. 별사탕이 우편으로 보냈다."],
  starsLit: ["야광별이다.", "일곱 개 붙였다."],
  starsDark: { 7: ["일곱 개다."], 8: ["여덟 개다."] },
  examOver: ["시험은 지난달에 끝났다.", "풀다 만 모의고사다."],
  enough: ["오늘은 그만 푼다."],
  allFour: ["전부 4번이다.", "사인펜은 안 지워진다."],
  wallpaper: ["벽지가 들떴다."],
  notYet: ["아직 안 끓는다."],
  steeping: ["젓가락으로 눌러 놨다."],
  tomorrow: ["내일 치운다."],
} as const;
/** 모의고사 답안지에 한 문제를 칠했을 때 */
export const marked = (question: number, answer: number): string => `${question}번 문제, 답 ${answer}번.`;
/** 다 칠해져 있는 답안지를 보았을 때 */
export const filledSheet = (mine: number): readonly string[] =>
  mine ? ["스무 문제가 다 칠해져 있다.", `나는 ${mine}번까지 풀었다.`] : ["스무 문제가 다 칠해져 있다.", "나는 안 풀었다."];
/** 할 일 종이 */
export const MY_HANDWRITING = "내 글씨다.";
export const ALL_DONE = "다 했다.";
export const slipCount = (n: number): string => `${n}장 붙였다.`;
export const TAPE_END = ["테이프가 늘어졌다.", "늘 여기서 멈춘다."] as const;
export const NOT_YET_BED = ["눕지 않는다."] as const;
export const BED: Readonly<Record<string, readonly string[]>> = {
  n1: ["눕지 않는다.", "누우면 아침이다."],
  n2: ["담요에서 귤 냄새가 난다."],
  n3: ["아침에 개어 놓고 나갔던 것 같은데."],
  n4: ["따뜻하다.", "보일러는 아까 켰다."],
};
export const CANT_SLEEP = "잠이 안 온다.";

// ---- 조작 안내
export const PAD = { left: "왼쪽 보기", forward: "앞으로", back: "뒤로", right: "오른쪽 보기" } as const;
export const STAND = "F2 일어나기";
export const TOUCH = "만지기";
export const SIT = "앉기";
export const KEYS = "이동 W A S D · 둘러보기 마우스/←→ · 앉기 F2";

// ---- 방 안 모니터에 비치는 통신 화면
export const NETWORK = "누리넷";
export const noteLine = (handle: string, text: string): string => `[쪽지] ${handle} : ${text}`;
/** 라디오를 켰을 때. 말이 나오면 그 말만 보이고, 아무 소리도 없으면 말하지 않는다 */
export const ON_AIR = { talk: [], song: ["모르는 노래가 나온다."], static: ["지지직거린다."], none: [] } as const;
/** 라디오에서 나오는 말 */
export const onAir = (line: string): string => `(라디오) ${line}`;
