// 그림자 굽기 일꾼. 화면이 멈추지 않게 따로 돈다 (bakeAll이 부른다).
import { bakeArrays, type BakeOpts } from "./bake";

const scope = self as unknown as { onmessage: ((e: MessageEvent<{ id: number; data: Float32Array[]; opts: BakeOpts }>) => void) | null; postMessage(m: unknown, t: Transferable[]): void };
scope.onmessage = (e) => {
  const { id, data, opts } = e.data;
  const out = bakeArrays(data, opts);
  scope.postMessage({ id, out }, out.map((a) => a.buffer));
};
