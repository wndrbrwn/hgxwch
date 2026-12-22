// 막 전환 테이프 라벨 (style-guide 1.2): 홀로그램 스티커가 붙은 VHS 테이프에 손글씨 라벨.
// 손글씨는 scripts/gen_tape_labels.mjs가 구운 PNG(/assets/hand/tape_act<n>.png). 파일이 없으면 기울인 글자로 대신한다.
// 둘 다 사람이 쓴 라벨로 바꿀 자리다 (AI_TELLS.md).
// 막 제목은 content/acts/act*.yaml title과 같아야 한다.

export const ACT_TITLES: Readonly<Record<number, string>> = {
  1: "평범한 밤",
  2: "사람이 쓴 규칙",
  3: "퍼져나감",
  4: "밀레니엄 번개",
};

import { useState } from "react";

export const TAPE_HAND_DIR = "/assets/hand";

const HOLO = ["#c8c8ff", "#ffc8ff", "#c8ffff", "#ffffc8"];

export function tapeLabelText(act: number): string | null {
  const title = ACT_TITLES[act];
  return title ? `${act}막 – ${title}` : null;
}

export function TapeLabel({ act }: { act: number }) {
  const text = tapeLabelText(act);
  const [missing, setMissing] = useState(false);
  if (!text) return null;
  return (
    <div className="tape" role="img" aria-label={`테이프 라벨 ${text}`}>
      <div className="tape-label">
        {missing ? (
          <span className="tape-hand">{text}</span>
        ) : (
          <img className="tape-hand-img" src={`${TAPE_HAND_DIR}/tape_act${act}.png`} alt="" onError={() => setMissing(true)} />
        )}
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
