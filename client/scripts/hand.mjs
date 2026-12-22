// 손글씨 흉내: 글자마다 기울기·크기·위치·줄 높이를 흔들고, 획 가장자리를 일그러뜨린다 (생성 스크립트 전용).
// 사람이 쓴 손글씨가 오기 전까지 쓰는 대체물이다 (AI_TELLS.md). 런타임에는 쓰지 않고 PNG로 구워 둔다.
// 필체(HANDS)는 사람마다 다르게: 기울기, 글자 크기 들쭉날쭉, 자간, 획 굵기, 떨림.

/** 사람별 필체. 내용(누가 무엇을 썼는지)은 content를 따르고, 여기서는 모양만 정한다 */
export const HANDS = {
  // 은하수 수첩: 작고 단정하지만 빠르게 쓴 글씨, 오른쪽으로 기움
  eunhasu: { slant: -8, size: 15, sizeJitter: 0.08, rotJitter: 4, yJitter: 1.2, gap: 0.92, weight: 0.2, wobble: 2.4, squash: 0.14, ink: "#23243f" },
  // 테이프 라벨: 굵은 펜으로 크게, 줄이 위로 올라감
  tape: { slant: -3, size: 30, sizeJitter: 0.14, rotJitter: 7, yJitter: 2.5, gap: 0.98, weight: 1.4, wobble: 3.4, squash: 0.16, ink: "#141414", rise: -0.6 },
};

let seed = 7;
export function reseed(n) {
  seed = n;
}
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

/** 필터 정의: 필체마다 떨림 정도가 다르다. <defs> 안에 넣는다 */
export function handDefs() {
  return Object.entries(HANDS)
    .map(
      ([id, h]) =>
        `<filter id="hand-${id}" x="-5%" y="-20%" width="110%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="${id.length * 13}"/><feDisplacementMap in="SourceGraphic" scale="${h.wobble * 2}" xChannelSelector="R" yChannelSelector="G"/><feGaussianBlur stdDeviation="0.25"/></filter>`,
    )
    .join("");
}

/**
 * 한 줄을 손글씨처럼. x,y는 첫 글자 바닥 왼쪽. 글자 폭은 글꼴 크기로 어림한다 (한글은 거의 정사각형).
 * 돌려주는 값: { svg, width }
 */
export function handLine(text, x, y, handId, fontFamily = "WenQuanYi Zen Hei") {
  const h = HANDS[handId];
  let cx = x;
  let out = "";
  for (const ch of [...text]) {
    if (ch === " ") {
      cx += h.size * 0.4;
      continue;
    }
    const size = h.size * (1 + (rnd() - 0.5) * 2 * h.sizeJitter);
    const dy = (rnd() - 0.5) * 2 * h.yJitter + (h.rise ?? 0) * (cx - x) * 0.05;
    const rot = (rnd() - 0.5) * 2 * h.rotJitter;
    const sx = 1 + (rnd() - 0.5) * 2 * h.squash;
    const narrow = /[0-9.,:\-–'"()]/.test(ch) || /[a-zA-Z]/.test(ch);
    out += `<text x="0" y="0" transform="translate(${cx.toFixed(1)} ${(y + dy).toFixed(1)}) skewX(${h.slant}) rotate(${rot.toFixed(1)}) scale(${sx.toFixed(2)} 1)" font-family="${fontFamily}" font-size="${size.toFixed(1)}" fill="${h.ink}" stroke="${h.ink}" stroke-width="${h.weight}">${ch.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>`;
    cx += size * sx * (narrow ? 0.55 : 1) * h.gap;
  }
  return { svg: `<g filter="url(#hand-${handId})">${out}</g>`, width: cx - x };
}
