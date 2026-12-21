// 막 전환 테이프 라벨 (style-guide 1.2): 홀로그램 스티커가 붙은 VHS 테이프에 손글씨 라벨.
// 손글씨 글꼴이 없어 기울인 글자로 대신한다 (사람이 나중에 손글씨로 바꾼다, AI_TELLS.md).
// 막 제목은 content/acts/act*.yaml title과 같아야 한다.

export const ACT_TITLES: Readonly<Record<number, string>> = {
  1: "평범한 밤",
  2: "사람이 쓴 규칙",
  3: "퍼져나감",
  4: "밀레니엄 번개",
};

const HOLO = ["#c8c8ff", "#ffc8ff", "#c8ffff", "#ffffc8"];

export function tapeLabelText(act: number): string | null {
  const title = ACT_TITLES[act];
  return title ? `${act}막 – ${title}` : null;
}

export function TapeLabel({ act }: { act: number }) {
  const text = tapeLabelText(act);
  if (!text) return null;
  return (
    <div className="tape" role="img" aria-label={`테이프 라벨 ${text}`}>
      <div className="tape-label">
        <span className="tape-hand">{text}</span>
        <span className="tape-holo" aria-hidden="true">
          {HOLO.map((c) => (
            <span key={c} style={{ background: c }} />
          ))}
        </span>
      </div>
      <div className="tape-window" aria-hidden="true">
        {"(○)      ▭▭▭▭      (○)"}
      </div>
    </div>
  );
}
