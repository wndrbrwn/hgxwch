// chiptune3(libopenmpt AudioWorklet)는 타입과 main 항목이 없어 파일 경로로 부른다. 여기서 쓰는 부분만 적는다.
declare module "chiptune3/chiptune3.js" {
  export class ChiptuneJsPlayer {
    constructor(cfg?: { context?: AudioContext; repeatCount?: number; stereoSeparation?: number; interpolationFilter?: number });
    gain: GainNode;
    onInitialized(handler: () => void): void;
    onError(handler: (e: { type: string }) => void): void;
    load(url: string): void;
    stop(): void;
  }
}
