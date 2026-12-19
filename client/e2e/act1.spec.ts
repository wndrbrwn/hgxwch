import { expect, test, type Page } from "@playwright/test";

const type = async (page: Page, t: string) => {
  await page.getByLabel("입력").fill(t);
  await page.keyboard.press("Enter");
};

async function signupAndConnect(page: Page) {
  await page.goto("/");
  await type(page, "김철수");
  await type(page, "철수");
  await expect(page.locator("[data-screen=modem]")).toBeVisible();
}

test("1막 실서버: 대화방에서 00:00, 02:22 입장을 차례로 보고 밤이 끝나면 방(VHS)으로 간다", async ({ page }) => {
  await signupAndConnect(page);
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible();
  await type(page, "1");
  await expect(page.locator("[data-screen=club]")).toBeVisible();
  await type(page, "3");
  await expect(page.locator("[data-screen=chat_room]")).toBeVisible();
  await expect(page.getByRole("log")).toContainText("HGXWCH 님이 입장하셨습니다", { timeout: 30_000 });
  await expect(page.getByRole("log")).toContainText("은하수 님이 입장하셨습니다", { timeout: 30_000 });
  // 밤이 끝나면 서버가 방(VHS) 화면으로 넘긴다
  await expect(page.locator("[data-screen=room_vhs]")).toBeVisible({ timeout: 60_000 });
});
