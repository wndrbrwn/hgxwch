// 여러 화면이 함께 쓰는 통신 상태 알림
/** 읽거나 보내지 못했다 */
export const LINE_NOISY = "*** 통신 상태가 고르지 않습니다 ***";
/** 행동 하나가 닿지 못했다 */
export const LINE_RETRY = "*** 통신 상태가 고르지 않습니다. 다시 시도하십시오 ***";
export const LINE_DOWN = "*** 통신 상태가 고르지 않습니다. 잠시만 기다리십시오 ***";
export const LINE_UP = "*** 다시 이어졌습니다 ***";
export const LINE_GONE = "*** 접속이 끊어졌습니다. 처음부터 다시 접속하십시오 ***";
export const LINE_CLOSED = "*** 지금은 접속할 수 없습니다. 나중에 다시 접속하십시오 ***";
/** 상태 막대의 전화 요금. won은 천 단위를 끊은 숫자 */
export const phoneCharge = (won: string): string => `전화 ${won}원`;
