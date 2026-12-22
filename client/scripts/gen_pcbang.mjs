// 4막 PC방 배경 소리 두 겹 (사람이 녹음하기 전까지의 대체물, AI_TELLS.md). 의존성 없음.
//   node scripts/gen_pcbang.mjs → public/assets/sfx/pcbang_game.wav, pcbang_crowd.wav (각 12초 루프)
// - pcbang_game: 멀리 여러 자리에서 새는 게임 효과음. 짧은 사각파 삑삑·낮은 잡음 터짐을 드문드문, 저역만 남겨 먹먹하게.
//   알아볼 수 있는 곡이나 실제 게임 소리를 흉내 내지 않는다.
// - pcbang_crowd: 웅성거림. 포먼트로 거른 잡음을 음절처럼 흔든 목소리 여러 개를 겹친다. 말은 알아들을 수 없다.
// 끝과 처음이 이어지도록 앞뒤를 겹쳐 섞는다. 피크는 작게 (-20dBFS 안팎), 층 음량은 sound.ts가 정한다.
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SR = 22050;
const LEN = 12;
const N = SR * LEN;
const X = Math.floor(SR * 0.6);

let seed = 19991231;
const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);

function wav(path, data, peakTarget) {
  const out = new Float64Array(N);
  for (let i = 0; i < N; i++) out[i] = data[i];
  for (let i = 0; i < X; i++) {
    const a = i / X;
    out[i] = data[i] * a + data[N + i] * (1 - a);
  }
  let peak = 0;
  for (const x of out) peak = Math.max(peak, Math.abs(x));
  const k = peakTarget / (peak || 1);
  const buf = Buffer.alloc(44 + N * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + N * 2, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(N * 2, 40);
  for (let i = 0; i < N; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i] * k)) * 32767), 44 + i * 2);
  writeFileSync(path, buf);
  console.log(path);
}

/** 한 극 저역 통과 (먹먹하게) */
function lowpass(x, a) {
  let y = 0;
  for (let i = 0; i < x.length; i++) x[i] = y += a * (x[i] - y);
}

/** 두 극 공진 필터 (포먼트) 계수 */
function resonator(freq, bw) {
  const r = Math.exp((-Math.PI * bw) / SR);
  return { a1: 2 * r * Math.cos((2 * Math.PI * freq) / SR), a2: -r * r, g: 1 - r };
}

function game() {
  const x = new Float64Array(N + X);
  // 자리 여러 곳: 각자 다른 간격으로 짧은 소리를 낸다
  for (let seat = 0; seat < 6; seat++) {
    const pan = 0.4 + rnd() * 0.6; // 거리감 (작을수록 멀다)
    let t = Math.floor(rnd() * SR);
    while (t < N + X) {
      const kind = rnd();
      if (kind < 0.55) {
        // 삑삑: 사각파 두세 음 짧게
        const notes = 2 + Math.floor(rnd() * 2);
        let f = 300 + rnd() * 700;
        for (let n = 0; n < notes; n++) {
          const len = Math.floor(SR * (0.04 + rnd() * 0.05));
          for (let i = 0; i < len && t + i < x.length; i++) {
            const env = 1 - i / len;
            x[t + i] += pan * 0.5 * env * (Math.sin((2 * Math.PI * f * i) / SR) > 0 ? 1 : -1);
          }
          t += len;
          f *= rnd() < 0.5 ? 1.26 : 0.8;
        }
      } else {
        // 낮은 터짐: 잡음을 빠르게 줄인다
        const len = Math.floor(SR * (0.15 + rnd() * 0.25));
        let lp = 0;
        for (let i = 0; i < len && t + i < x.length; i++) {
          lp += 0.05 * (rnd() - 0.5 - lp);
          x[t + i] += pan * 2.5 * lp * Math.exp((-5 * i) / len);
        }
        t += len;
      }
      t += Math.floor(SR * (0.6 + rnd() * 2.5));
    }
  }
  lowpass(x, 0.12);
  return x;
}

function crowd() {
  const x = new Float64Array(N + X);
  const people = 7;
  for (let p = 0; p < people; p++) {
    const base = 0.25 + rnd() * 0.75; // 가까움
    const f1 = 450 + rnd() * 300;
    const f2 = 1100 + rnd() * 700;
    const r1 = resonator(f1, 120);
    const r2 = resonator(f2, 180);
    let y1a = 0, y1b = 0, y2a = 0, y2b = 0;
    // 음절 박자: 초당 3~5, 말하다 쉬다
    const syl = 3 + rnd() * 2;
    let talking = rnd() < 0.6;
    let next = Math.floor(SR * (1 + rnd() * 3));
    const pitch = 110 + rnd() * 120;
    for (let i = 0; i < x.length; i++) {
      if (i >= next) {
        talking = !talking;
        next = i + Math.floor(SR * (talking ? 1.5 + rnd() * 3 : 0.8 + rnd() * 2.5));
      }
      if (!talking) continue;
      const ph = (i / SR) * syl * 2 * Math.PI + p;
      const env = Math.max(0, Math.sin(ph)) ** 2;
      // 성대 비슷한 펄스 + 숨소리
      const src = (Math.sin((2 * Math.PI * pitch * i) / SR) > 0.95 ? 1 : 0) + (rnd() - 0.5) * 0.3;
      const o1 = r1.g * src + r1.a1 * y1a + r1.a2 * y1b;
      y1b = y1a; y1a = o1;
      const o2 = r2.g * src + r2.a1 * y2a + r2.a2 * y2b;
      y2b = y2a; y2a = o2;
      x[i] += base * env * (o1 + 0.5 * o2);
    }
  }
  lowpass(x, 0.18); // 벽 너머처럼 먹먹하게
  return x;
}

wav(resolve(root, "public/assets/sfx/pcbang_game.wav"), game(), 0.1);
wav(resolve(root, "public/assets/sfx/pcbang_crowd.wav"), crowd(), 0.1);
