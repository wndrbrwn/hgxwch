// 마구 치는 사람. 화면에 보이는 번호·명령·버튼을 아무렇게나 누르고, 가끔 새로 고친다. MONKEY=판 수 로만 켠다
// TALK_DIR을 주면 대화방과 PC방에서는 말을 많이 걸고, 오간 말을 TALK_DIR/<씨앗>.txt에 남긴다 (사람이 대답을 읽어 볼 때)
// 오류, 화면 넘침, 오래 막히는 화면을 찾는다: MONKEY=3 SEED=1 npx playwright test monkey
import { appendFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { screenOf, signup, type } from "./helpers";

const RUNS = Number(process.env.MONKEY ?? 0);
const SEED = Number(process.env.SEED ?? 1);
const MINUTES = Number(process.env.MINUTES ?? 4);
const WORDS = ["안녕하세요", "저는 김철수예요", "규칙 누가 썼어요", "02:22에 누가 와요", "ㅋㅋㅋ", "/?", "/편지", "/규칙", "/쪽지", "/카운터", "/q", "/단서", "/비교", "3 가짜", "5 작성자 0000", "8 지목 0000", "4 메모 이상하다", "확대", "/w 별사탕 안녕", "/귓 은하수 뭐해", "222.MOD", "1004", "0412", "GO HOME", "~galaxy", "x".repeat(200), "<b>굵게</b>", "★철수"];
const TALK_DIR = process.env.TALK_DIR;
const TALK = ["안녕하세요~", "다들 안 주무세요?", "밖에 눈 와요?", "저 오늘 알바 잘렸어요 ㅠㅠ", "배고프다 라면 먹을까", "요즘 무슨 노래 들어요?", "별사탕님은 몇 살이에요?", "브릿팝님 기타 쳐요?", "0000님 왜 말이 없어요", "출근중님 회사예요?", "새벽세시님 오늘도 근무세요?", "은하수님 그 수첩 뭐예요?", "방장님 이 방 언제 만들었어요?", "그 편지 받은 사람 또 있어요?", "편지 누가 쓴 거예요?", "저 편지 안 보냈는데 어떡해요", "규칙 어기면 어떻게 돼요?", "1997년에 무슨 일 있었어요?", "상우가 누구예요?", "물고기자리 아세요?", "여기 한 명 더 있는 것 같은데", "무서워요", "그거 거짓말이죠?", "왜 숨겨요?", "제 비밀번호가 뭐였죠", "2000년 되면 컴퓨터 다 멈춰요?", "내일 뭐 해요?", "고마워요", "아 짜증나", "그럼 이만 잘게요", "ㅇㅇ", "?", "02:22에 접속하면 어떻게 돼요?", "사진 봤어요?", "테이프에 뭐 녹음돼 있어요?"];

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
    let heard: string[] = [];
    const say = (line: string) => TALK_DIR && appendFileSync(`${TALK_DIR}/${SEED + run}.txt`, `${line}\n`);
    while (Date.now() < end) {
      const at = await screenOf(page).catch(() => "?");
      if (TALK_DIR && (at === "chat_room" || at === "offline")) {
        // 새로 뜬 줄만 (지난번에 본 줄은 뺀다)
        const lines = (await page.locator("main").innerText({ timeout: 3000 }).catch(() => "")).split("\n").filter((l) => /^\[[^\]]+\] ?\S/.test(l.trim()));
        for (const l of lines) if (!heard.includes(l)) say(l);
        heard = [...heard, ...lines].slice(-200);
      }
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
        if (TALK_DIR && has && (at === "chat_room" || at === "offline") && !/선택 ?>|\[규칙 노트\]|\[편지함/.test(text) && rnd() < 0.8) {
          const w = pick(TALK);
          trail.push(`${at}:${w}`);
          say(`> ${w}`);
          await type(page, w);
          await page.waitForTimeout(5000 + rnd() * 4000);
        } else if (r < 0.03) {
          trail.push(`${at}:새로고침`);
          await page.reload();
          same.since = Date.now(); // 접속 연출이 처음부터 다시 돈다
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
