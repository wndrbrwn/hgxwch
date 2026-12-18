/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** mock: 브라우저 안 mock 서버, http(기본): 실제 서버 */
  readonly VITE_API_MODE?: "mock" | "http";
}
