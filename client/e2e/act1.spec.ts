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

test("1막 실서버: 가입 → 모뎀 → 접속하면 밤 이벤트가 끝까지 흘러 방(VHS) 화면으로 끝난다", async ({ page }) => {
  await signupAndConnect(page);
  // 02:22까지의 이벤트가 오고 밤이 끝나면 서버가 screen: room_vhs를 보낸다
  await expect(page.locator("[data-screen=room_vhs]")).toBeVisible({ timeout: 30_000 });
});

// 의도한 흐름: 메뉴 → 동호회 → 대화방에 앉아 있는 동안 00:00 편지와 02:22가 시간 순서로 온다.
// 지금은 서버가 접속 직후 밤 전체를 한꺼번에 내보내서(delay_sec 무시) 대화방에 닿기 전에 밤이 끝난다.
test.fixme("1막 실서버: 대화방에서 00:00 편지, 02:22 접속을 차례로 본다 (서버 이벤트 페이싱 필요)", async ({ page }) => {
  await signupAndConnect(page);
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible();
  await type(page, "1");
  await type(page, "3");
  await expect(page.locator("[data-screen=chat_room]")).toBeVisible();
  await expect(page.getByRole("log")).toContainText("HGXWCH 님이 입장하셨습니다", { timeout: 30_000 });
  await expect(page.getByRole("log")).toContainText("은하수 님이 입장하셨습니다", { timeout: 30_000 });
});
