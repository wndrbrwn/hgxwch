// 대화 줄에 찍히는 알림 문장과, 그 문장을 알아보는 함수를 한곳에 둔다.
// 서버가 문장만 보내서 글로 알아볼 수밖에 없는 것들이다. 다른 언어판을 만들 때는 여기의 문장과 식을 함께 바꾼다.

/** 게임 밖 안내의 머리말 (server/app/ai/written.py OUTSIDE) */
export const OUTSIDE = "[게임 밖 안내]";
export const isOutside = (text: string): boolean => text.startsWith(OUTSIDE);

/** "쪽지가 도착했습니다. (보낸 사람: 별사탕)"이면 보낸 사람. 비어 있을 수도 있다 (4막). 그 알림이 아니면 null */
export const noteFrom = (text: string): string | null => /^쪽지가 도착했습니다\. \(보낸 사람: ?(.*)\)$/.exec(text.trim())?.[1]?.trim() ?? null;

/** 접속을 끊을 때 서버가 찍는 줄 */
const HUNG_UP = "접속을 종료합니다.";
export const isHungUp = (text: string): boolean => text.trim() === HUNG_UP;

export const joinedLine = (handle: string): string => `*** ${handle}님이 입장하셨습니다 ***`;
export const leftLine = (handle: string): string => `*** ${handle}님이 퇴장하셨습니다 ***`;

/** 입장·퇴장 줄이면 누구인지와 방향. 서버와 콘텐츠의 문장은 "님" 앞을 띄우기도 한다 */
export function presenceOf(text: string): { handle: string; joined: boolean } | null {
  const m = /^\*\*\*\s*(.+?)\s*님이 (입장|퇴장)하셨습니다/.exec(text.trim());
  return m ? { handle: m[1]!, joined: m[2] === "입장" } : null;
}
