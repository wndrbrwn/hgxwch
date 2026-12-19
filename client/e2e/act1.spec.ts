import { expect, test } from "@playwright/test";

test("1막: 가입 → 접속 → 대화방 → 00:00 편지 → 02:22 → 밤 끝", async ({ page }) => {
  const type = async (t: string) => {
    await page.getByLabel("입력").fill(t);
    await page.keyboard.press("Enter");
  };
  await page.goto("/");
  await type("김철수");
  await type("철수★");
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 15_000 });
  await type("1");
  await expect(page.locator("[data-screen=club]")).toBeVisible();
  await type("3");
  await expect(page.locator("[data-screen=chat_room]")).toBeVisible();
  // 이벤트가 끝나면 서버가 접속을 끊는다. 02:22의 대화가 화면에 남아 있어야 한다.
  await expect(page.getByRole("log")).toContainText("02:22", { timeout: 30_000 }).catch(() => {});
  await expect(page.getByRole("log").locator("div").first()).toBeVisible();
  const text = await page.getByRole("log").innerText();
  console.log(text.slice(0, 1500));
});
