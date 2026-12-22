// 막 전환 테이프 라벨 손글씨 (style-guide 1.2 "1막 – 평범한 밤" 손글씨 라벨). 투명 배경 PNG를 막마다 굽는다.
// 사람이 쓴 라벨이 오기 전까지 쓰는 대체물이다 (AI_TELLS.md). 실행: node scripts/gen_tape_labels.mjs
// 글은 src/fx/TapeLabel.tsx의 tapeLabelText를 그대로 쓴다 (content/acts title과 같다는 테스트가 그쪽에 있다).
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { handDefs, handLine, reseed } from "./hand.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(root, "public/assets/hand");
const vite = await createServer({ root, logLevel: "error", server: { middlewareMode: true }, appType: "custom" });
const { ACT_TITLES, tapeLabelText } = await vite.ssrLoadModule("/src/fx/TapeLabel.tsx");
await vite.close();

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 480, height: 60 } });
for (const act of Object.keys(ACT_TITLES).map(Number)) {
  reseed(act * 31);
  const line = handLine(tapeLabelText(act), 6, 42, "tape");
  const w = Math.ceil(line.width + 16);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="60" viewBox="0 0 ${w} 60"><defs>${handDefs()}</defs>${line.svg}</svg>`;
  await tab.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await tab.locator("svg").screenshot({ path: `${out}/tape_act${act}.png`, omitBackground: true });
  console.log(`${out}/tape_act${act}.png`);
}
await browser.close();
