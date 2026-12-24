// 예고편 자막 카드, 스토어 대표 이미지, itch.io 배너
import { mkdirSync, renameSync } from "node:fs";
import { chromium } from "@playwright/test";
const R = new URL("../../../docs/store/images/", import.meta.url).pathname; mkdirSync("press/cards", { recursive: true });
const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto("http://localhost:5266/assets/fonts/OFL.txt");
const base = `<style>@font-face{font-family:N;src:url(/assets/fonts/neodgm.woff2)}*{margin:0;box-sizing:border-box}body{font-family:N;-webkit-font-smoothing:none}</style>`;
const cards = { c1: "1999년 12월 27일 밤.", c2: "96시간 안에\n일곱 명에게 보내십시오.", c3: "규칙이 밤마다 늘었다.\n쓴 사람은 우리 중에 있다.", c4: "2000년 1월 1일 0시까지." };
for (const [k, t] of Object.entries(cards)) {
  await p.setContent(base + `<body style="background:#0000a8;color:#fff;height:720px"><div style="position:absolute;left:96px;top:64px;font-size:32px">▶ PLAY</div><div style="position:absolute;right:96px;top:64px;font-size:32px">SP</div><div style="position:absolute;left:96px;bottom:150px;font-size:64px;line-height:1.4;white-space:pre">${t}</div></body>`);
  await p.evaluate(() => document.fonts.load("64px N", "가")); await p.waitForTimeout(400); await p.screenshot({ path: `press/cards/${k}.png` });
}
const cover = `<body style="width:1260px;height:1000px;background:url(/assets/logo/store_sticker16.png)"></body>`;
await p.setViewportSize({ width: 1260, height: 1000 }); await p.setContent(base + cover); await p.waitForTimeout(800); await p.screenshot({ path: "press/cover2x.png" });
// 1999년 개인 홈페이지풍 배너. 숫자는 장식 (222)
await p.setViewportSize({ width: 960, height: 260 });
await p.setContent(base + `<body style="background:#000080 url(/assets/homepage/star.gif) 0 0/44px 44px;color:#fff;text-align:center;border:4px ridge #c0c0c0;height:260px;padding-top:22px"><div style="display:inline-block;background:#000080;padding:8px 28px"><div style="color:#ffff55;font-size:32px">★ 별빛통신 ★</div><img src="/assets/logo/title_logo.png" style="height:120px;margin:-6px 0 -10px;object-fit:cover;object-position:50% 45%;width:420px"><div style="font-size:16px;margin-top:10px">당신은 <span style="background:#000;color:#5f5;border:2px inset #c0c0c0;padding:0 6px">0000222</span> 번째 손님입니다</div><div style="font-size:16px;margin-top:8px;color:#5ff">[ 1024x768에 맞춰져 있습니다 ]</div></div></body>`);
await p.waitForTimeout(900); await p.screenshot({ path: R + "itch_banner.png" });
// 로고 없는 골목
const c = await b.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: "press/tmp", size: { width: 1280, height: 720 } } });
const q = await c.newPage(); await q.goto("http://localhost:5266/index.html"); await q.addStyleTag({ content: ".tour,.title-logo,.title-press,.title-sticker{opacity:0!important}" }); await q.waitForTimeout(13000);
const v = q.video(); await c.close(); renameSync(await v.path(), "press/clips/alley.webm"); await b.close();
