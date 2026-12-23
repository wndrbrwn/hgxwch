// 확인용 시험판의 막대 글. 게임 문구가 아니다.
import type { TourStop } from "../api/mock/tour";

export const TOUR_OPEN = "밤 고르기";
export const TOUR_CLOSE = "접기";
export const STOPS: readonly { stop: TourStop; label: string }[] = [
  { stop: "signup", label: "처음" },
  { stop: "n1", label: "27일" },
  { stop: "n2", label: "28일" },
  { stop: "n3", label: "29일" },
  { stop: "n4", label: "30일" },
  { stop: "n5", label: "31일" },
  { stop: "pcbang", label: "PC방" },
  { stop: "midnight", label: "자정" },
  { stop: "bad", label: "끊긴 밤" },
];
