/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** mock: 브라우저 안 mock 서버, tour: 적어 둔 다섯 밤을 다시 보는 확인용, http(기본): 실제 서버 */
  readonly VITE_API_MODE?: "mock" | "tour" | "http";
}
