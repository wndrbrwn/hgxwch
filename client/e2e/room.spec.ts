import { expect, test } from "@playwright/test";
import { signup, type } from "./helpers";

test("방: 대화하다 일어나서 방을 만지고, 앉으면 치던 글이 그대로 있다", async ({ page }) => {
  // e2e 서버는 밤이 20초 만에 끝난다. 이 테스트는 방만 보므로 밤이 화면을 바꾸지 않게 이벤트를 막는다
  await page.route("**/events", (r) => r.fulfill({ status: 200, contentType: "text/event-stream", body: ": \n\n" }));
  await page.goto("/");
  await expect(page.locator("[data-screen=title]")).toBeVisible();
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await type(page, "김철수");
  await type(page, "철수");
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".room-canvas")).toBeVisible();
  await type(page, "1");
  await expect(page.locator("[data-screen=club]")).toBeVisible();
  await type(page, "3");
  await expect(page.locator("[data-screen=chat_room]")).toBeVisible();

  await page.getByLabel("입력").fill("아직 안 보낸 말");
  await page.keyboard.press("F2");
  await expect(page.locator(".room-hud")).toBeVisible();
  await expect(page.locator("main")).toBeHidden();
  // 창 쪽을 보고 커튼을 친다. 걷는 키는 입력줄에 들어가지 않는다
  await expect(page.locator(".room-label")).toContainText("앉기", { timeout: 5_000 });
  await page.keyboard.down("ArrowRight");
  await expect(page.locator(".room-label")).toContainText("커튼 치기", { timeout: 10_000 });
  await page.keyboard.up("ArrowRight");
  await page.keyboard.press("KeyE");
  await expect(page.locator(".room-label")).toContainText("커튼 걷기", { timeout: 10_000 });
  await page.keyboard.press("KeyW");

  await page.keyboard.press("F2");
  await expect(page.locator("main")).toBeVisible({ timeout: 5_000 });
  await expect(page.locator(".room-hud")).toHaveCount(0);
  await expect(page.getByLabel("입력")).toHaveValue("아직 안 보낸 말");
  await expect(page.getByLabel("입력")).toBeFocused();
});

test("방: 휴대폰에서도 일어나고 걷고 다시 앉는다", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.route("**/events", (r) => r.fulfill({ status: 200, contentType: "text/event-stream", body: ": \n\n" }));
  await signup(page);
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 20_000 });
  await page.locator("main").getByText("동호회").tap();
  await expect(page.locator("[data-screen=club]")).toBeVisible();
  await page.getByText("F2 일어나기").tap();
  await expect(page.locator(".room-label")).toContainText("앉기", { timeout: 10_000 });
  const right = page.getByLabel("오른쪽 보기");
  await right.dispatchEvent("pointerdown", { pointerType: "touch", pointerId: 7 });
  await expect(page.locator(".room-label")).toContainText("커튼 치기", { timeout: 10_000 });
  await right.dispatchEvent("pointerup", { pointerType: "touch", pointerId: 7 });
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/vp/touch.png` });
  await page.getByText("만지기").tap();
  await expect(page.locator(".room-label")).toContainText("커튼 걷기", { timeout: 10_000 });
  await page.getByRole("button", { name: "앉기", exact: true }).tap();
  await expect(page.locator("main")).toBeVisible({ timeout: 5_000 });
  await ctx.close();
});
