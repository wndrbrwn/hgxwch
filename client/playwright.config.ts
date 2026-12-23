import { defineConfig } from "@playwright/test";

// 실제 서버(FastAPI)와 Vite dev 서버를 띄워 1막 흐름을 끝까지 돌린다.
// CLOCK_SCALE을 크게 줘서 게임 밤이 몇 초 안에 끝난다. LLM은 쓰지 않는 경로만 탄다.
// 포트는 환경 변수로 바꿀 수 있다 (다른 작업 폴더의 서버가 이미 떠 있을 때).
const API_PORT = process.env.E2E_API_PORT ?? "8123";
const WEB_PORT = process.env.E2E_WEB_PORT ?? "5173";

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  // 밤을 여러 번 넘기는 테스트는 무겁다. 한꺼번에 많이 돌리면 느린 PC에서 시간 초과가 나서 둘씩만
  workers: 2,
  use: { baseURL: `http://localhost:${WEB_PORT}` },
  // restart.spec은 서버를 제 손으로 껐다 켠다. vite는 한 폴더에 개발 서버를 하나만 두므로 이때는 공용 서버를 띄우지 않고 그 테스트만 돌린다
  testMatch: process.env.RESTART_SERVER ? /restart\.spec\.ts/ : undefined,
  webServer: process.env.RESTART_SERVER ? [] : [
    {
      command: `cd ../server && CLOCK_SCALE=15 LLM_WARMUP=0 uv run --with uvicorn uvicorn app.main:app --port ${API_PORT}`,
      url: `http://localhost:${API_PORT}/docs`,
      reuseExistingServer: true,
    },
    { command: `API_TARGET=http://localhost:${API_PORT} npm run dev -- --port ${WEB_PORT} --strictPort`, url: `http://localhost:${WEB_PORT}`, reuseExistingServer: false },
  ],
});
