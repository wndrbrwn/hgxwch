// 예고편·스크린샷 재료. build:tour 결과를 http://localhost:5266 에 띄워 두고 실제 게임 화면을 찍는다. 순서는 trailer.sh
import { mkdirSync, renameSync } from "node:fs";
import { chromium } from "@playwright/test";
const only = process.argv.slice(2);
const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const clips = {
  title: async (h) => { await h.wait(12000); },
  chat: async (h) => { await h.go("27일"); await h.wait(6000); await h.say("1", 1500); await h.say("3", 60000); await h.type("다들 편지 받았어요?"); await h.wait(12000); },
  letter: async (h) => { await h.go("28일"); await h.wait(6000); await h.say("1", 1500); await h.say("3", 9000); await h.say("/편지", 12000); },
  rules: async (h) => { await h.go("29일"); await h.wait(6000); await h.say("1", 1500); await h.say("3", 9000); await h.say("/규칙", 8000); },
  room: async (h) => { await h.go("29일"); await h.wait(5000); await h.p.getByRole("button", { name: /일어나기/ }).click().catch(() => console.log("no stand")); await h.wait(14000); },
  home: async (h) => { await h.go("29일"); await h.wait(6000); await h.say("GO HOME ~galaxy", 9000); },
  bbs: async (h) => { await h.go("30일"); await h.wait(6000); await h.say("1", 1500); await h.say("1", 5000); await h.say("1", 8000); },
  walk: async (h) => { await h.go("PC방"); await h.wait(40000); },
  mid: async (h) => { await h.go("자정"); await h.wait(45000); },
};
for (const [name, run] of Object.entries(clips)) {
  if (only.length && !only.includes(name)) continue;
  const c = await b.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: "press/tmp", size: { width: 1280, height: 720 } } });
  const p = await c.newPage(); p.on("pageerror", (e) => console.log(name, e.message));
  const t0 = Date.now(); let on = true;
  await p.goto("http://localhost:5266/index.html"); await p.addStyleTag({ content: ".tour{opacity:0!important}" });
  const h = { p, wait: (ms) => p.waitForTimeout(ms), go: (l) => p.getByRole("button", { name: l, exact: true }).click(),
    type: async (t) => { const i = p.getByRole("textbox").first(); await i.focus(); await p.keyboard.type(t, { delay: 160 }).catch(() => {}); },
    say: async (t, ms) => { await p.getByRole("textbox").first().fill(t).catch(() => console.log(name, "no input", t)); await p.keyboard.press("Enter"); await p.waitForTimeout(ms); } };
  const loop = (async () => { while (on) { const s = Math.round((Date.now() - t0) / 1000); await p.screenshot({ path: `press/st/${name}_${String(s).padStart(3, "0")}.png` }).catch(() => {}); await new Promise((r) => setTimeout(r, 2500)); } })();
  await run(h); on = false; await loop; const v = p.video(); await c.close(); renameSync(await v.path(), `press/clips/${name}.webm`); console.log(name, Math.round((Date.now() - t0) / 1000));
}
await b.close();
