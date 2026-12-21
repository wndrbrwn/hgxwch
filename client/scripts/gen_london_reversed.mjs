// 런던.wav 거꾸로 재생 때 얹는 작은 목소리의 대체물. 의존성 없음:
//   node scripts/gen_london_reversed.mjs public/assets/sfx/london_reversed.wav
// 사람 녹음이 없어서 숨소리(잡음)를 포먼트로 걸러 알아들을 수 없는 세 음절 속삭임처럼 만든다.
// 이름을 부르는 진짜 목소리는 사람이 나중에 녹음한다 (AI_TELLS.md). 같은 씨앗이면 항상 같은 파일.
import { writeFileSync } from "node:fs";

const SR = 22050;
const LEN = 4; // 초
const N = SR * LEN;
const out = new Float64Array(N);

let seed = 19971221;
const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);

function resonator(f, bw) {
  const r = Math.exp((-Math.PI * bw) / SR);
  let y1 = 0, y2 = 0, c = 2 * r * Math.cos((2 * Math.PI * f) / SR);
  const g = 1 - r;
  return {
    set(nf) { c = 2 * r * Math.cos((2 * Math.PI * nf) / SR); },
    step(x) { const y = g * x + c * y1 - r * r * y2; y2 = y1; y1 = y; return y; },
  };
}
const onePoleLP = (fc) => { const a = Math.exp((-2 * Math.PI * fc) / SR); let y = 0; return (x) => (y = (1 - a) * x + a * y); };

// 음절: [시작초, 길이초, F1, F2] — 한국어 모음 근처 (아·이·우 사이), 뜻 없는 소리
const SYL = [
  [1.0, 0.32, 700, 1200],
  [1.4, 0.28, 350, 2200],
  [1.75, 0.45, 450, 900],
];
const f1 = resonator(500, 120), f2 = resonator(1500, 160);
for (const [t0, len, a, b] of SYL) {
  const s0 = Math.floor(t0 * SR);
  for (let i = 0; i < len * SR; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.06) * Math.min(1, (len - t) / 0.12);
    // 속삭임: 성대 떨림 없이 숨(잡음)만
    const x = (rnd() - 0.5) * env;
    f1.set(a * (1 - 0.1 * t)); f2.set(b * (1 - 0.05 * t));
    out[s0 + i] += f1.step(x) * 1.0 + f2.step(x) * 0.6;
  }
}

// 전화선 대역 + 옅은 잡음, 앞뒤로 천천히
const lp = onePoleLP(3000);
for (let i = 0; i < N; i++) {
  const s = i / SR;
  out[i] = lp(out[i]) + (rnd() - 0.5) * 0.004;
  out[i] *= Math.max(0, Math.min(1, s / 0.5, (LEN - s) / 0.8));
}

// 피크 -18dBFS 이하. 작게 (놀래키기 금지)
let peak = 0;
for (const x of out) peak = Math.max(peak, Math.abs(x));
const k = Math.min(1, 0.125 / peak);

const buf = Buffer.alloc(44 + N * 2);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + N * 2, 4); buf.write("WAVE", 8);
buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
buf.write("data", 36); buf.writeUInt32LE(N * 2, 40);
for (let i = 0; i < N; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i] * k)) * 32767), 44 + i * 2);
writeFileSync(process.argv[2] ?? "public/assets/sfx/london_reversed.wav", buf);
