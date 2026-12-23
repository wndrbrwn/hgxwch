// 마구 치는 사람. 화면에 보이는 번호·명령·버튼을 아무렇게나 누르고, 가끔 새로 고친다. MONKEY=판 수 로만 켠다
// TALK_DIR을 주면 대화방과 PC방에서는 말을 많이 걸고, 오간 말을 TALK_DIR/<씨앗>.txt에 남긴다 (사람이 대답을 읽어 볼 때)
// 오류, 화면 넘침, 오래 막히는 화면을 찾는다: MONKEY=3 SEED=1 npx playwright test monkey (홈페이지는 HOMEPAGE=1)
import { appendFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { openHomepage, passNight, reachMenu, screenOf, signup, type } from "./helpers";

// PHONE=1이면 세로 휴대폰 창에서 손가락으로 누른다
if (process.env.PHONE) test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const RUNS = Number(process.env.MONKEY ?? 0);
const SEED = Number(process.env.SEED ?? 1);
const MINUTES = Number(process.env.MINUTES ?? 4);
const WORDS = ["안녕하세요", "저는 김철수예요", "규칙 누가 썼어요", "02:22에 누가 와요", "ㅋㅋㅋ", "/?", "/편지", "/규칙", "/쪽지", "/카운터", "/q", "/단서", "/비교", "3 가짜", "5 작성자 0000", "8 지목 0000", "4 메모 이상하다", "확대", "/w 별사탕 안녕", "/귓 은하수 뭐해", "222.MOD", "1004", "0412", "GO HOME", "~galaxy", "x".repeat(200), "<b>굵게</b>", "★철수"];
/** HOMEPAGE=1이면 둘째 밤 홈페이지에서 시작한다. 아무렇게나 쳐서는 거의 닿지 못하는 화면이다 */
const HOMEPAGE = !!process.env.HOMEPAGE;
const HOME_WORDS = ["글쓰기", "글쓰기", "잘 보고 갑니다. 또 와도 되요?", "010-1234-5678", "/뒤로", "1004", "<b>굵게</b>", "x".repeat(200)];
const TALK_DIR = process.env.TALK_DIR;
/** 한 줄이 한 이야기다. 고르면 그 안의 말을 차례로 이어 묻는다 */
const TALK: readonly (readonly string[])[] = [
  ["은하수님 어디 사세요?", "아 그럼 여기까지 얼마나 걸렸어요?", "차 끊기면 어떻게 가요"],
  ["그 수첩에 제 이름도 있어요?", "몇 번인데요?", "그 사람들 다 만나 본 거예요?", "만나면 뭐라고 물어봤어요?"],
  ["0000님 로그 왜 지웠어요?", "용량 때문이라는 게 말이 돼요?", "누가 지우라고 했어요?", "백업은요?"],
  ["브릿팝님 런던 간 적 없죠?", "그럼 목소리는 누구예요", "근데 왜 계속 거짓말했어요?", "화난 거 아니에요 그냥 궁금해서"],
  ["별사탕님 앨범 좀 보여 주세요", "이 사람은 누구예요?", "언제 찍은 건데요?", "지금은 어디 있는데요"],
  ["새벽세시님 그날 접속해 있었다면서요", "뭐라고 쳤는데요?", "왜 안 보냈어요?", "지금이라도 말하면 되잖아요"],
  ["저기 빈자리는 누구 거예요?", "연락은 해 봤어요?", "옷은 언제부터 있었는데요"],
  ["저도 그날 있었어야 했나요?", "제가 뭘 할 수 있었을까요", "그래도 미안하네요"],
  ["답장하면 큰일 나요?", "이미 했는데요", "농담이에요 ㅋㅋ", "진짜로 했으면요?"],
  ["엄마가 전화 끊으래요 전화비 나온다고", "이번 달 5만원 나왔대요", "한 시간만 더 할게요"],
  ["수능 또 망쳤어요", "삼수까지 하면 인생 끝일까요", "아무나 뭐라고 좀 해 줘요"],
  ["여자친구랑 헤어졌어요", "제가 먼저 말했는데 왜 제가 힘들죠", "술 마실까요"],
  ["혹시 게임 뭐 하세요", "저 그거 되게 못해요", "언제 한판 해요"],
  ["방금 전화벨 울렸는데 받으니까 끊겼어요", "두 번째예요", "번호 아는 사람 있어요?"],
  ["누가 문 두드리는데 열까요?", "아무 말도 안 해요", "갔나 봐요"],
  ["강아지 키우는 사람 있어요?", "우리 집 개가 자꾸 모니터 보고 짖어요"],
  ["님들 진짜 이름이 뭐예요", "왜 다들 말을 돌려요", "알겠어요 안 물어볼게요"],
  ["이거 다 짜고 치는 거죠", "누가 제일 먼저 시작했어요?", "끝나긴 해요?"],
  ["혈액형이 뭐예요?", "저는 뭐 같아요?", "아 그건 좀"],
  ["크리스마스에 뭐 했어요?", "저는 집에만 있었어요", "내년엔 다르겠죠"],
  ["방 인원이 왜 안 맞아요?", "세어 봤는데 한 명 많아요", "방금 줄었어요"],
  ["라디오에서 이상한 소리 들려요", "거꾸로 들으면 말 같아요", "녹음해 둘까요"],
  ["ㅎㅇ", "ㅎㅎ", "ㅂㅂ"],
  ["뭐하세요들", "저도 껴 줘요", "무슨 얘기 중이었는데요?"],
  ["오타 났네요 죄송", "아까 한 말은 취소요"],
  ["근데요", "아니에요", "그냥 좀 이상해서요"],
  ["그 사람 지금 살아 있어요?", "확인한 사람은 없는 거네요", "왜 아무도 신고 안 했어요"],
  ["제가 일곱 번째예요?", "여섯 번째는 누군데요", "순서가 중요해요?"],
];

for (let run = 0; run < RUNS; run++)
  test(`마구 치기 ${SEED + run}`, async ({ page }) => {
    test.setTimeout(MINUTES * 60_000 + (HOMEPAGE ? 240_000 : 60_000));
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
      if (m.location().url.endsWith("/save")) return; // 진행 보관이 없는 서버도 있다. 한 번 묻고 그만둔다
      if (m.type() === "error" && !/409|ERR_ABORTED|network error/i.test(m.text())) void note(`CONSOLE ${m.text().slice(0, 200)}`);
    });
    await signup(page);
    if (HOMEPAGE) {
      await reachMenu(page);
      await passNight(page);
      await openHomepage(page);
    }
    const seen: Record<string, number> = {};
    const end = Date.now() + MINUTES * 60_000;
    let endings = 0;
    let same = { text: "", since: Date.now() };
    let heard: string[] = [];
    let story: string[] = [];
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
      if (at === "title") {
        // 느린 기계에서는 새로 고친 뒤 누른 키를 놓치기도 한다
        await page.keyboard.press("Enter");
        await page.waitForTimeout(500);
        continue;
      }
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
          if (!story.length) story = [...pick(TALK)];
          const w = story.shift()!;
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
          await (process.env.PHONE ? p.tap({ timeout: 1000 }) : p.click({ timeout: 1000 }));
        } else if (r < 0.7 && has) {
          // 홈페이지에서 0은 나가기다. 그 화면을 보려는 판에서는 치지 않는다
          const k = String(HOMEPAGE && at === "homepage" ? 1 + Math.floor(rnd() * 9) : Math.floor(rnd() * 10));
          trail.push(`${at}:${k}`);
          await type(page, k);
        } else if (r < 0.95 && has) {
          const w = pick(at === "homepage" ? HOME_WORDS : HOMEPAGE && rnd() < 0.8 ? ["GO HOME ~galaxy"] : WORDS);
          trail.push(`${at}:${w.slice(0, 16)}`);
          await type(page, w);
        } else if (r < 0.97) {
          // 일어나 방을 돌아다니다 앉는다. 다시 앉으면 입력줄이 풀려 있어야 한다
          trail.push(`${at}:F2`);
          await page.keyboard.press("F2");
          await page.waitForTimeout(1500);
          for (let i = 0; i < 6 && (await page.locator("[data-away]").count()); i++) {
            const key = pick(["KeyW", "KeyA", "KeyD", "ArrowLeft", "ArrowRight", "KeyE", "KeyE"]);
            await page.keyboard.down(key);
            await page.waitForTimeout(200 + rnd() * 900);
            await page.keyboard.up(key);
          }
          await page.keyboard.press("Escape");
          await expect(page.locator("[data-away]")).toHaveCount(0, { timeout: 20_000 }).catch(() => note(`앉지 못함: ${at}`));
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
