// 마구 치는 사람. 화면에 보이는 번호·명령·버튼을 아무렇게나 누르고, 가끔 새로 고친다. MONKEY=판 수 로만 켠다
// 오류, 화면 넘침, 오래 막히는 화면을 찾는다: MONKEY=3 SEED=1 npx playwright test monkey
import { expect, test } from "@playwright/test";
import { screenOf, signup, type } from "./helpers";

const RUNS = Number(process.env.MONKEY ?? 0);
const SEED = Number(process.env.SEED ?? 1);
const MINUTES = Number(process.env.MINUTES ?? 4);
const WORDS = ["안녕하세요", "저는 김철수예요", "규칙 누가 썼어요", "02:22에 누가 와요", "ㅋㅋㅋ", "/?", "/편지", "/규칙", "/쪽지", "/카운터", "/q", "/단서", "/비교", "3 가짜", "5 작성자 0000", "8 지목 0000", "4 메모 이상하다", "확대", "/w 별사탕 안녕", "/귓 은하수 뭐해", "222.MOD", "1004", "0412", "GO HOME", "~galaxy", "x".repeat(200), "<b>굵게</b>", "★철수"];

for (let run = 0; run < RUNS; run++)
  test(`마구 치기 ${SEED + run}`, async ({ page }) => {
    test.setTimeout(MINUTES * 60_000 + 60_000);
    let seed = (SEED + run) * 7919;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]!;
    const trail: string[] = [];
    const problems = new Set<string>();
    const note = async (p: string) => {
      if (problems.has(p)) return;
      problems.add(p);
      console.log(`[${SEED + run}] ${p}\n   앞서: ${trail.slice(-8).join(" → ")}`);
      if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/mk/${SEED + run}_${problems.size}.png` });
    };
    page.on("pageerror", (e) => void note(`PAGEERROR ${e.message}`));
    page.on("console", (m) => {
      // 409는 서버가 막은 행동이다 (가로막힌 접속 종료 등)
      if (m.type() === "error" && !/409|ERR_ABORTED|network error/i.test(m.text())) void note(`CONSOLE ${m.text().slice(0, 200)}`);
    });
    await signup(page);
    const seen: Record<string, number> = {};
    const end = Date.now() + MINUTES * 60_000;
    let endings = 0;
    let same = { text: "", since: Date.now() };
    while (Date.now() < end) {
      const at = await screenOf(page).catch(() => "?");
      seen[at] = (seen[at] ?? 0) + 1;
      if (await page.locator("[role=alert].dropped").count()) await note("그리다 깨짐 (Dropped)");
      const text = (await page.locator("main").innerText({ timeout: 3000 }).catch(() => "")).replace(/\d\d:\d\d/g, "");
      if (text !== same.text) same = { text, since: Date.now() };
      else if (Date.now() - same.since > 40_000) {
        await note(`40초째 그대로: ${at}`);
        same.since = Date.now();
      }
      const wide = await page.evaluate(() => {
        const t = document.querySelector(".term");
        return t && t.scrollWidth > t.clientWidth + 1 ? t.scrollWidth - t.clientWidth : 0;
      }).catch(() => 0);
      if (wide) await note(`가로 넘침 ${wide}px: ${at}`);
      if (at === "ending") {
        endings++;
        await page.keyboard.press("Space");
        await page.waitForTimeout(400);
        if (await page.locator("[data-screen=title]").count()) break;
        continue;
      }
      const r = rnd();
      const input = page.getByLabel("입력");
      const has = (await input.count()) === 1;
      const picks = page.locator("main .pick");
      const n = await picks.count();
      try {
        if (r < 0.03) {
          trail.push(`${at}:새로고침`);
          await page.reload();
          await expect(page.locator("[data-screen=title]")).toBeVisible({ timeout: 15_000 });
          await page.keyboard.press("Space");
          await page.waitForTimeout(500);
          await page.keyboard.press("Enter");
        } else if (r < 0.4 && n) {
          const p = picks.nth(Math.floor(rnd() * n));
          trail.push(`${at}:누름(${((await p.innerText({ timeout: 500 })) || "").slice(0, 16)})`);
          await p.click({ timeout: 1000 });
        } else if (r < 0.7 && has) {
          const k = String(Math.floor(rnd() * 10));
          trail.push(`${at}:${k}`);
          await type(page, k);
        } else if (r < 0.95 && has) {
          const w = pick(WORDS);
          trail.push(`${at}:${w.slice(0, 16)}`);
          await type(page, w);
        } else {
          trail.push(`${at}:Esc`);
          await page.keyboard.press("Escape");
        }
      } catch {
        // 누르려던 줄이 그새 사라졌다
      }
      await page.waitForTimeout(200 + rnd() * 900);
    }
    console.log(`[${SEED + run}] 화면 ${JSON.stringify(seen)} 엔딩 ${endings} 마지막 ${trail.slice(-5).join(" → ")}`);
    expect([...problems]).toEqual([]);
  });
