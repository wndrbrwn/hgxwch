// 방 영상(VHS)과 막 전환 테이프 라벨에 보이는 문구. 다른 언어판을 만들 때 이 파일을 옮긴다.

export const TITLE = "방 영상";
export const KEYS = { play: "1 재생", reverse: "2 거꾸로", zoom: "3 확대", leave: "0 나가기" } as const;
export const CASSETTE = "카세트";
/** 카세트 라벨. 초점이 맞을 때만 읽힌다. 그림(props/cassette_focus.png)에도 같은 글이 있다 */
export const CASSETTE_LABEL = "쌤 곡";
export const EMPTY_ROOM = "빈 방";

/** 막 제목. content/acts/act*.yaml title과 같아야 한다. 손글씨 그림(hand/tape_act<n>.png)에도 같은 글이 있다 */
export const ACT_TITLES: Readonly<Record<number, string>> = {
  1: "평범한 밤",
  2: "사람이 쓴 규칙",
  3: "퍼져나감",
  4: "밀레니엄 번개",
};
export const actLabel = (act: number, title: string): string => `${act}막 – ${title}`;
export const tapeAlt = (label: string): string => `테이프 라벨 ${label}`;
