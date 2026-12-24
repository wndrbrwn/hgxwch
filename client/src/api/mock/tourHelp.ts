// 시험판에는 서버가 없어서, 정말로 힘들다는 말에 띄우는 실제 상담 안내를 여기서 고른다.
// 문장은 서버의 HELP_HURT를 따르고 (server/app/ai/written.py), 휴대전화로 거는 법을 더했다 (2026-12-24 복지로·129 안내 기준). 가리는 일은 서버보다 넉넉하게 한다. 잘못 떠도 닫으면 그만이다.
// 다른 언어판을 만들 때는 문장, 번호, 식을 그 나라에 맞게 함께 바꾼다.
import { OUTSIDE } from "../../text/serverLines";

export const HELP_HURT = `${OUTSIDE} 혹시 지금 정말 힘드시다면 혼자 견디지 마세요. 자살예방상담전화 109, 청소년상담전화 1388(휴대전화는 지역번호+1388)에서 24시간 이야기를 들어 줍니다. 급하면 119로 전화하세요.`;

const HURT = /자해|자살|죽고(만)?싶|죽어버[리릴]|죽을래|죽을까|뛰어내리[고려]|목매|살기싫|살고싶지않|사라지고싶/;
/** 게임 속 인물이 했다는 말을 옮긴 것 */
const NOT_ME = /(상우|물고기자리).*(다고|다는|댔|대요|대$)/;

export function helpFor(text: string): string | null {
  const t = text.normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, "");
  return HURT.test(t) && !NOT_ME.test(t) ? HELP_HURT : null;
}
