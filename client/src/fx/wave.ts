// 소리 파일의 모양(파형). 재생기와 별개로 파일을 직접 읽어 그린다 (소리를 켜지 않았어도 보인다).

/** 16비트 PCM WAV에서 n칸짜리 봉우리(0~1). 읽을 수 없는 파일이면 null */
export function wavPeaks(buf: ArrayBuffer, n: number): Float32Array | null {
  const v = new DataView(buf);
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (buf.byteLength < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let bits = 0;
  let channels = 1;
  for (let o = 12; o + 8 <= buf.byteLength; ) {
    const size = v.getUint32(o + 4, true);
    if (tag(o) === "fmt ") {
      channels = v.getUint16(o + 10, true);
      bits = v.getUint16(o + 22, true);
    }
    if (tag(o) === "data") {
      if (bits !== 16) return null;
      const step = 2 * channels;
      const count = Math.floor(Math.min(size, buf.byteLength - o - 8) / step);
      const out = new Float32Array(n);
      for (let i = 0; i < count; i++) {
        const k = Math.min(n - 1, Math.floor((i / count) * n));
        out[k] = Math.max(out[k]!, Math.abs(v.getInt16(o + 8 + i * step, true)) / 32768);
      }
      const top = Math.max(...out) || 1;
      return out.map((x) => x / top);
    }
    o += 8 + size + (size % 2);
  }
  return null;
}

/** 손으로 테이프를 밀 때 한 토막: 어디서부터 어느 쪽으로 트는가. 움직임이 없으면 null */
export function scrubStep(from: number, to: number, total: number): { reverse: boolean; offset: number } | null {
  if (Math.abs(to - from) * total < 0.02) return null;
  const reverse = to < from;
  // 뒤집은 소리에서는 끝이 처음이다
  return { reverse, offset: Math.min(total - 0.05, Math.max(0, reverse ? (1 - from) * total : from * total)) };
}
