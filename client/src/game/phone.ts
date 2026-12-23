// 전화 요금. 서버가 세는 통화 도수를 상태 줄의 금액으로 바꾼다.
import { phoneCharge } from "../text/line";
import type { SessionState } from "../api/types";

// 명세(shared/openapi.json)에 LineView가 들어오면 생성된 타입으로 바꾼다
export interface PhoneLine {
  units: number;
  units_max?: number | null;
  state?: "open" | "no_carrier";
}
export const UNIT_WON = 45;

export const lineOf = (s: SessionState | null | undefined): PhoneLine | null => (s as { line?: PhoneLine | null } | null | undefined)?.line ?? null;

/** "전화 1,350원". 아직 한 도수도 쓰지 않았으면 비운다 */
export function phoneBill(line: PhoneLine | null): string {
  if (!line || line.units <= 0) return "";
  return phoneCharge(String(line.units * UNIT_WON).replace(/\B(?=(\d{3})+$)/g, ","));
}

/** 통하던 선이 막 끊긴 순간인가. 이어서 접속했을 때 이미 끊겨 있던 것은 세지 않는다 */
export const lostCarrier = (before: SessionState | null, after: SessionState | null): boolean => {
  const b = lineOf(before);
  return !!b && b.state !== "no_carrier" && lineOf(after)?.state === "no_carrier";
};
