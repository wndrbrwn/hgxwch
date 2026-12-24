// 문 닫은 PC방 시험판의 문구
export const WATCH = {
  title: "문 닫을 시간",
  goal: "켜진 모니터 일곱 대를 끄고, 안쪽 비상구로 나간다.",
  warn: "손님이 하나 남아 있다. 보고 있으면 움직이지 않는다.",
  desk: "걷기 W A S D · 둘러보기 마우스 · 끄기 E 누르고 있기 · 소리는 켜고",
  touch: "왼쪽을 밀어 걷기 · 오른쪽을 밀어 둘러보기 · 끄기 누르고 있기 · 소리는 켜고",
  go: "[ 들어가기 ]",
  resume: "[ 이어서 하기 ]",
  again: "[ 다시 ]",
  off: "끄기",
  offKey: "E 누르고 있기",
  scene: "불 꺼진 PC방",
  noScene: "이 브라우저에서는 3D 화면을 그릴 수 없다.",
  caught: (left: number) => (left > 0 ? `모니터 ${left}대가 켜져 있었다.` : "모니터는 다 꺼져 있었다."),
  out: "문을 잠갔다.",
  took: (sec: number) => `${Math.floor(sec / 60)}분 ${Math.floor(sec % 60)}초`,
} as const;
