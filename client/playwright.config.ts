import { defineConfig } from "@playwright/test";

// 실제 서버(FastAPI)와 Vite dev 서버를 띄워 1막 흐름을 끝까지 돌린다.
// CLOCK_SCALE을 크게 줘서 게임 밤이 몇 초 안에 끝난다. LLM은 쓰지 않는 경로만 탄다.
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  use: { baseURL: "http://localhost:5173" },
  webServer: [
    {
      command: "cd ../server && CLOCK_SCALE=400 uv run --with uvicorn uvicorn app.main:app --port 8123",
      url: "http://localhost:8123/docs",
      reuseExistingServer: true,
    },
    { command: "API_TARGET=http://localhost:8123 npm run dev -- --port 5173 --strictPort", url: "http://localhost:5173", reuseExistingServer: false },
  ],
});
