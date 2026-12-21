/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 개발 중 실제 서버(docker compose up, :8000)로 /api 요청을 넘긴다.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": process.env.API_TARGET ?? "http://localhost:8000",
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    passWithNoTests: true,
    exclude: ["e2e/**", "node_modules/**", "dist/**"],
  },
});
