// 문 닫은 PC방 시험판의 문구
export const WATCH = {
  title: "문 닫을 시간",
  goal: "켜진 모니터를 다 끄고 나간다.",
  desk: "걷기 W A S D · 둘러보기 마우스 · 끄기 E 누르고 있기 · 소리는 켜고",
  touch: "왼쪽을 밀어 걷기 · 오른쪽을 밀어 둘러보기 · 끄기 누르고 있기 · 소리는 켜고",
  go: "[ 들어가기 ]",
  resume: "[ 이어서 하기 ]",
  again: "[ 다시 ]",
  off: "끄기",
  offKey: "E 누르고 있기",
  scene: "불 꺼진 PC방",
  noScene: "이 브라우저에서는 3D 화면을 그릴 수 없다.",
  /** 왼쪽 위에 늘 보이는 할 일 */
  left: (n: number) => (n > 0 ? `켜진 모니터 ${n}대` : "비상구로 나가기"),
  /** 처음 겪을 때 한 번씩 */
  tips: {
    first: "파란 화면 앞으로 가서 끈다",
    moved: "안 보는 사이에 다가온다",
    stare: "계속 쳐다보면 사라진다",
    gone: "어딘가에 다시 나타난다. 발소리가 난다",
  },
  /** 왜 잡혔는지 */
  caught: (steps: number) => `안 보는 사이 ${steps}걸음 다가왔다.`,
  caughtLeft: (left: number, sec: number) => `${left > 0 ? `남은 모니터 ${left}대` : "모니터는 다 껐다"} · ${Math.floor(sec / 60)}분 ${Math.floor(sec % 60)}초`,
  out: "문을 잠갔다.",
  took: (sec: number) => `${Math.floor(sec / 60)}분 ${Math.floor(sec % 60)}초`,
} as const;
