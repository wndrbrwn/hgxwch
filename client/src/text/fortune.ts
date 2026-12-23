// 오늘의 운세에 보이는 글. 다른 언어판을 만들 때 이 파일을 옮긴다. ai_tell: 에이전트가 씀
import { padCells } from "./cells";

export const TITLE = "오늘의 운세";
export const SIGNS = ["쥐띠", "소띠", "호랑이띠", "토끼띠", "용띠", "뱀띠", "말띠", "양띠", "원숭이띠", "닭띠", "개띠", "돼지띠"] as const;
/** 첫 밤의 쥐띠부터. 밤마다 한 띠씩 뒤로 밀려 돌려쓴다 */
export const FORTUNES: readonly string[] = [
  "귀인이 북쪽에서 온다. 문단속을 하고 잘 것.",
  "뜻밖의 돈이 들어오나 전화 요금으로 나간다.",
  "말을 아끼면 이롭다. 글도 말이다.",
  "오래된 물건에서 반가운 것이 나온다. 도로 넣어 둘 것.",
  "윗사람의 잔소리에 답이 있다. 끝까지 들을 것.",
  "멀리서 소식이 온다. 급히 답하지 말 것.",
  "길에서 아는 얼굴을 만난다. 이름은 나중에 생각난다.",
  "먹을 복이 있다. 라면은 한 개만 끓일 것.",
  "잃어버린 물건은 이미 찾아본 곳에 있다.",
  "새로운 만남이 있다. 상대는 구면이라고 한다.",
  "눈길을 조심할 것. 서두르면 늦는다.",
  "하던 일이 잘 풀린다. 일찍 자면 더 잘 풀린다.",
];
export const signRow = (a: { no: number; sign: string }, b: { no: number; sign: string }): string => `${padCells(`${a.no}. ${a.sign}`, 18)}${b.no}. ${b.sign}`;
export const BACK = "0. 이전 메뉴";
export const ASK = "띠 번호 > ";
export const head = (sign: string): string => `[ ${sign} ]`;
export const otherYesterday = (sign: string): string => `어제는 ${sign}로 보셨습니다.`;
export const UNFINISHED = "두다 만 것은 그대로 둘 것. 자리는 정해져 있다.";
export const NEXT_YEAR = "2000년 운세는 준비 중입니다.";
export const SEEN = "이미 보신 운세입니다.";
export const FOOT = "운세는 매일 바뀝니다. 재미로만 보십시오.";
