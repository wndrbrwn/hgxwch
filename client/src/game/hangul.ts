// 한/영 전환을 잊고 친 글을 영문 자판 글자로 되돌린다 (두벌식). "해 ㅗㅐㅡㄷ" → "go home"
const LEAD = ["r", "R", "s", "e", "E", "f", "a", "q", "Q", "t", "T", "d", "w", "W", "c", "z", "x", "v", "g"];
const VOWEL = ["k", "o", "i", "O", "j", "p", "u", "P", "h", "hk", "ho", "hl", "y", "n", "nj", "np", "nl", "b", "m", "ml", "l"];
const TAIL = ["", "r", "R", "rt", "s", "sw", "sg", "e", "f", "fr", "fa", "fq", "ft", "fx", "fv", "fg", "a", "q", "qt", "t", "T", "d", "w", "c", "z", "x", "v", "g"];
// 낱자 ㄱ(U+3131)~ㅣ(U+3163)
const JAMO = [
  "r", "R", "rt", "s", "sw", "sg", "e", "E", "f", "fr", "fa", "fq", "ft", "fx", "fv", "fg", "a", "q", "Q", "qt", "t", "T", "d", "w", "W", "c", "z", "x", "v", "g",
  ...VOWEL,
];

export function toKeys(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) {
      const n = c - 0xac00;
      out += LEAD[Math.floor(n / 588)]! + VOWEL[Math.floor((n % 588) / 28)]! + TAIL[n % 28]!;
    } else if (c >= 0x3131 && c <= 0x3163) out += JAMO[c - 0x3131]!;
    else out += ch;
  }
  return out;
}
