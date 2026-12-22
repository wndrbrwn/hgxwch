// 밀레니엄 카운트다운 (style-guide 1.2 "화면 구석에 항상"). 게임 시계는 현지 시각 그대로 "1999-12-28T23:00:00".

const Y2K = Date.UTC(2000, 0, 1, 0, 0, 0);

/** 2000년 1월 1일 0시까지 남은 분. 시계가 없거나 지났으면 null */
export function minutesToY2K(gameClock: string | null | undefined): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(gameClock ?? "");
  if (!m) return null;
  const now = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  const min = Math.floor((Y2K - now) / 60000);
  return min > 0 ? min : null;
}

/** 메뉴 막대 구석 표시: "★D-4", 31일은 "★D-DAY". 지났으면 빈 문자열 */
export function barCountdown(gameClock: string | null | undefined): string {
  const min = minutesToY2K(gameClock);
  if (min === null) return "";
  const d = Math.ceil(min / 1440) - 1; // 달력 날짜로 센다: 31일 0시부터는 D-DAY
  return d > 0 ? `★D-${d}` : "★D-DAY";
}
