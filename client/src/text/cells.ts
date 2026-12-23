// 고정폭 통신 화면의 글자 폭. 칸을 맞추거나 줄을 나누는 곳은 모두 이것을 쓴다.
// 두 칸 글자: 한글·자모·한자, 전각 문장부호, 그리고 글꼴에서 16px로 그려지는 기호(★☆♥※○●◆□■♪①…). 2026-12 글꼴 폭을 재서 정했다
const WIDE = /[\u1100-\u11ff\u3000-\u303f\u3130-\u318f\u4e00-\u9fff\uac00-\ud7a3\uff00-\uffef\u203b\u2460-\u24ff\u25a0-\u25ff\u2605\u2606\u2660\u2663\u2665\u2666\u266a]/;

/** 한글과 전각 기호는 두 칸으로 센다 (고정폭 통신 화면 기준) */
export function cells(s: string): number {
  let n = 0;
  for (const ch of s) n += WIDE.test(ch) ? 2 : 1;
  return n;
}

/** 칸 수 w에 맞춰 자르거나 공백으로 채운다. 두 칸 글자가 끝에 걸리면 빼고 한 칸을 채운다 */
export function padCells(s: string, w: number): string {
  let out = "";
  let n = 0;
  for (const ch of s) {
    const c = WIDE.test(ch) ? 2 : 1;
    if (n + c > w) break;
    out += ch;
    n += c;
  }
  return out + " ".repeat(w - n);
}
