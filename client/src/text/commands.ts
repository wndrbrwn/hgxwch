// 여러 화면이 함께 쓰는 명령어. 다른 언어판을 만들 때 여기에 그 언어의 낱말을 더한다.

/** 나가기. 한/영 전환을 잊고 친 "/q"(/ㅂ)도 받는다 */
const EXIT: ReadonlySet<string> = new Set(["0", "/나가기", "/q", "/ㅂ"]);
export const isExit = (input: string): boolean => EXIT.has(input.trim().toLowerCase());
