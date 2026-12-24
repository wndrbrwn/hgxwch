/// <reference types="vitest/config" />
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// chiptune3.worklet.js는 빌드 때 그림처럼 그대로 복사되어, 안에서 부르는 ./libopenmpt.worklet.js가 빠진다.
// 같은 폴더(assets/)에 원래 이름으로 넣어 준다.
function chiptuneWorklet(): Plugin {
  return {
    name: "chiptune3-libopenmpt",
    apply: "build",
    generateBundle() {
      const file = createRequire(import.meta.url).resolve("chiptune3/libopenmpt.worklet.js");
      this.emitFile({ type: "asset", fileName: "assets/libopenmpt.worklet.js", source: readFileSync(file) });
    },
  };
}

// 확인용 시험판은 하위 폴더에서도 열린다. 코드 속 글자로 적힌 /assets 주소를 문서 기준으로 바꾼다.
function relativeAssets(): Plugin {
  return {
    name: "relative-assets",
    apply: (_, env) => env.command === "build" && (env.mode === "tour" || env.mode === "watch"),
    generateBundle(_, bundle) {
      for (const f of Object.values(bundle)) if (f.type === "chunk") f.code = f.code.replace(/(["'`(])\/assets(?=["'`/])/g, "$1./assets");
    },
  };
}

// 개발 중 실제 서버(docker compose up, :8000)로 /api 요청을 넘긴다.
export default defineConfig(({ mode }) => ({
  plugins: [react(), chiptuneWorklet(), relativeAssets()],
  // chiptune3는 import.meta.url 기준으로 AudioWorklet 파일을 찾는다. 미리 묶으면 경로가 깨져서 뺀다.
  // 문 닫은 PC방 시험판(watch.html)만 따로 만든다. 게임 빌드에는 들어가지 않는다
  ...(mode === "watch" ? { build: { rollupOptions: { input: "watch.html" } } } : {}),
  optimizeDeps: { exclude: ["chiptune3"] },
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
    // 전체 실행 때 jsdom 파일이 동시에 돌면 waitFor 기본 1초를 넘기는 일이 있어 한도를 늘린다
    setupFiles: ["src/test.setup.ts"],
    // 위 한도(10초)를 서너 번 채워도 넘지 않게
    testTimeout: 40_000,
  },
}));
