// 런던.wav 생성기. 의존성 없음: node scripts/gen_london.mjs public/assets/sfx/london.wav
// 삐삐 음성사서함 메시지: 안내음 한 번, 국제전화 너머 알아들을 수 없는 웅얼거림, 테이프 잡음.
// 사람 목소리 녹음이 아니라 포먼트 합성이다 (AI_TELLS.md에 표시). 같은 씨앗이면 항상 같은 파일.
import { writeFileSync } from "node:fs";

const SR = 22050;
const LEN = 9; // 초
const N = SR * LEN;
const out = new Float64Array(N);

let seed = 19991228;
const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);

// 2극 공진 필터 (대역통과)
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
const onePoleHP = (fc) => { const lp = onePoleLP(fc); return (x) => x - lp(x); };

// 1) 안내음 "삐—" : 0.7~1.1초, 작게
for (let i = Math.floor(0.7 * SR); i < 1.1 * SR; i++) {
  const t = i / SR - 0.7;
  const env = Math.min(1, t / 0.02) * Math.min(1, (0.4 - t) / 0.02);
  out[i] += 0.06 * env * Math.sin(2 * Math.PI * 1000 * t);
}

// 2) 목소리 웅얼거림 : 1.5~8.0초. 모음 포먼트 사이를 미끄러지며, 낱말 묶음 사이에 쉼
const VOWELS = [[730, 1090, 2440], [270, 2290, 3010], [300, 870, 2240], [530, 1840, 2480], [570, 840, 2410], [640, 1190, 2390]];
const syl = []; // {start, dur, v, stress}
let t = 1.5;
while (t < 7.6) {
  const words = 2 + Math.floor(rnd() * 4);
  for (let w = 0; w < words && t < 7.6; w++) {
    const d = 0.12 + rnd() * 0.16;
    syl.push({ start: t, dur: d, v: VOWELS[Math.floor(rnd() * VOWELS.length)], stress: rnd() < 0.3 });
    t += d + 0.02 + rnd() * 0.05;
  }
  t += 0.25 + rnd() * 0.35; // 숨 쉬는 쉼
}
const f1 = resonator(500, 90), f2 = resonator(1500, 120), f3 = resonator(2500, 160);
const voiceLP = onePoleLP(1800);
const voice = new Float64Array(N);
let phase = 0;
let cur = VOWELS[0].slice();
let si = 0;
for (let i = Math.floor(1.5 * SR); i < 8.0 * SR; i++) {
  const s = i / SR;
  while (si < syl.length - 1 && s > syl[si].start + syl[si].dur) si++;
  const y = syl[si];
  const into = s - y.start;
  let env = 0;
  if (into >= 0 && into <= y.dur) env = Math.sin((Math.PI * into) / y.dur) ** 0.6 * (y.stress ? 1 : 0.7);
  // 문장 끝으로 갈수록 내려가는 음높이, 강세에서 살짝 올라감
  const pitch = 165 - 30 * ((s - 1.5) / 6.5) + (y.stress ? 25 : 0) + 6 * Math.sin(2 * Math.PI * 5 * s);
  for (let k = 0; k < 3; k++) cur[k] += (y.v[k] - cur[k]) * 0.0015; // 포먼트가 천천히 미끄러짐
  f1.set(cur[0]); f2.set(cur[1]); f3.set(cur[2]);
  phase += pitch / SR;
  let src = 0;
  if (phase >= 1) { phase -= 1; src = 1; }
  src = voiceLP(src * 40) + (rnd() - 0.5) * 0.05; // 펄스 + 숨소리
  // 자음: 음절 머리에 짧은 잡음
  if (into >= 0 && into < 0.03 && rnd() < 0.8) src += (rnd() - 0.5) * 0.6;
  const v = f1.step(src) * 1.0 + f2.step(src) * 0.6 + f3.step(src) * 0.3;
  voice[i] = v * env;
}
// 목소리는 RMS 기준으로 맞추고 튀는 끝은 부드럽게 눌러, 첫 음절이 툭 튀지 않게 한다
let ve = 0, vn = 0;
for (const x of voice) if (x !== 0) { ve += x * x; vn++; }
const vk = 0.05 / Math.sqrt(ve / Math.max(1, vn));
for (let i = 0; i < N; i++) out[i] += 0.15 * Math.tanh((voice[i] * vk) / 0.15);

// 3) 전화선: 300~3000Hz로 좁히고 더 먹먹하게, 가끔 끊김
const hp1 = onePoleHP(300), hp2 = onePoleHP(300), lp1 = onePoleLP(2600), lp2 = onePoleLP(2600);
let drop = 0;
for (let i = 0; i < N; i++) {
  if (drop > 0) drop--;
  else if (i > 2 * SR && rnd() < 0.6 / SR) drop = Math.floor(SR * (0.05 + rnd() * 0.15));
  out[i] = lp2(lp1(hp2(hp1(out[i])))) * (drop > 0 ? 0.08 : 1);
}

// 4) 테이프 잡음 + 늘어짐(음량 흔들림), 앞뒤로 천천히 들어오고 나감
const hissLP = onePoleLP(5000);
for (let i = 0; i < N; i++) {
  const s = i / SR;
  const wow = 1 + 0.08 * Math.sin(2 * Math.PI * 0.7 * s);
  const crackle = rnd() < 3 / SR ? (rnd() - 0.5) * 0.3 : 0;
  out[i] = out[i] * wow + hissLP((rnd() - 0.5) * 0.06) + crackle;
  const fade = Math.min(1, s / 0.4, (LEN - s) / 0.6);
  out[i] *= Math.max(0, fade);
}

// 5) 피크가 -12dBFS를 넘지 않게 한다 (놀래키기 금지: 크게 만들지 않는다)
let peak = 0;
for (const x of out) peak = Math.max(peak, Math.abs(x));
const k = Math.min(1, 0.25 / peak);

const buf = Buffer.alloc(44 + N * 2);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + N * 2, 4); buf.write("WAVE", 8);
buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
buf.write("data", 36); buf.writeUInt32LE(N * 2, 40);
for (let i = 0; i < N; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i] * k)) * 32767), 44 + i * 2);
writeFileSync(process.argv[2] ?? "public/assets/sfx/london.wav", buf);
