// 서버가 잠들었다 깨어나 세션이 사라져도, 브라우저에 봉해 둔 진행으로 이어지는가.
// 봉인을 지원하는 서버 폴더를 RESTART_SERVER로 줄 때만 돈다 (이 테스트가 서버를 직접 껐다 켠다):
// RESTART_SERVER=~/projects/hgxwch-zero/server npx playwright test restart
import { spawn, type ChildProcess } from "node:child_process";
import { expect, test } from "@playwright/test";
import { goUntil, screenOf, signup, type } from "./helpers";

const DIR = process.env.RESTART_SERVER;
const API = Number(process.env.RESTART_API_PORT ?? 8171);
const WEB = Number(process.env.RESTART_WEB_PORT ?? 5211);

const running: ChildProcess[] = [];
const run = (cmd: string, args: string[], cwd: string, env: Record<string, string>) => {
  const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: "ignore", detached: true });
  running.push(p);
  return p;
};
/** uv·npx가 띄운 자식까지 함께 끈다. 다 꺼질 때까지 기다린다 */
const stop = (p: ChildProcess) =>
  new Promise<void>((done) => {
    if (p.exitCode !== null || p.signalCode !== null) return done();
    p.once("exit", () => done());
    process.kill(-p.pid!, "SIGKILL");
  });
const up = (url: string) => expect.poll(() => fetch(url).then((r) => r.ok, () => false), { timeout: 60_000 }).toBe(true);

const startServer = async () => {
  const p = run("uv", ["run", "--with", "uvicorn", "uvicorn", "app.main:app", "--port", String(API)], DIR!, {
    LLM_PROVIDER: "none",
    LLM_WARMUP: "0",
    CONTENT_DIR: "../content",
    SESSION_SEAL_KEY: "e2e-only-seal-key-0123456789abcdef-0123456789",
  });
  await up(`http://localhost:${API}/docs`);
  return p;
};

test.use({ baseURL: `http://localhost:${WEB}` });
test.afterEach(async () => {
  await Promise.all(running.splice(0).map(stop));
});

test("서버가 꺼졌다 켜져도 하던 밤이 이어지고, 새로 고쳐도 이어진다", async ({ page }) => {
  test.skip(!DIR, "RESTART_SERVER가 없다");
  test.setTimeout(300_000);
  let server = await startServer();
  run("npx", ["vite", "--port", String(WEB), "--strictPort"], process.cwd(), { API_TARGET: `http://localhost:${API}` });
  await up(`http://localhost:${WEB}/`);
  await signup(page);
  await goUntil(page, "chat_room", 60_000);
  const id = await page.evaluate(() => (JSON.parse(localStorage.getItem("hgxwch.save")!) as { id: string }).id);

  // 탭이 가려지면 바로 봉한다
  const saved = page.waitForResponse((r) => r.url().endsWith("/save"));
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });
  expect((await saved).status()).toBe(200);
  await expect.poll(() => page.evaluate(() => !!localStorage.getItem("hgxwch.sealed"))).toBe(true);

  await stop(server);
  // 개발용 프록시는 뒤쪽이 죽어도 열린 연결을 닫지 않는다. 화면은 45초 동안 아무것도 오지 않는 것으로 알아챈다
  await expect(page.getByRole("log")).toContainText("잠시만 기다리십시오", { timeout: 75_000 });
  const restored = page.waitForResponse((r) => r.url().endsWith("/restore"), { timeout: 60_000 });
  server = await startServer();
  expect((await restored).status()).toBe(200);
  await expect(page.getByRole("log")).toContainText("다시 이어졌습니다", { timeout: 60_000 });
  expect(await screenOf(page)).toBe("chat_room");
  await type(page, "안녕하세요");
  await expect(page.getByRole("log")).toContainText("[철수] 안녕하세요");
  await expect(page.getByRole("log").locator("[class*=nick-]").first()).toBeVisible({ timeout: 60_000 });
  // 말을 만들지 않는 서버에는 통화 도수가 없다
  await expect(page.locator("main")).not.toContainText("NO CARRIER");
  await expect(page.locator(".bar")).not.toContainText("전화 ");

  // 다시 꺼졌다 켜진 뒤 새로 고쳐도 같은 게임이다
  await stop(server);
  await startServer();
  await page.reload();
  await expect(page.locator("[data-screen=title] img.title-logo")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.locator(".title-press")).toContainText("이어서 접속");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-screen=chat_room]")).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem("hgxwch.save")!) as { id: string }).id)).toBe(id);
});
