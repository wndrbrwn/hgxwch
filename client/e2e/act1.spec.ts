import { expect, test, type Page } from "@playwright/test";

const type = async (page: Page, t: string) => {
  await page.getByLabel("입력").fill(t);
  await page.keyboard.press("Enter");
};

async function signupAndConnect(page: Page) {
  await page.goto("/");
  // 타이틀: 첫 키로 소리를 켜고, 엔터로 접속한다
  await expect(page.locator("[data-screen=title] img")).toBeVisible();
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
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

test("게시판 실서버: 목록에서 글을 열고 찾기로 거른다", async ({ page }) => {
  await signupAndConnect(page);
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible();
  await type(page, "1");
  await expect(page.locator("[data-screen=club]")).toBeVisible();
  await type(page, "1");
  const bbs = page.locator("[data-screen=bbs]");
  await expect(bbs).toContainText("[1/");
  await type(page, "찾기 런던");
  await expect(bbs).toContainText('"런던" 찾기');
  // 순위는 서버 검색이 정한다. 제목 줄에서 번호를 읽어 연다.
  const row = bbs.locator("div", { hasText: /^\s*\d+ Hi\. 런던 크리스마스/ }).last();
  const no = ((await row.textContent()) ?? "").trim().split(" ")[0] ?? "";
  await type(page, no);
  await expect(bbs).toContainText("대필 알바");
  await type(page, "0");
  await type(page, "0");
  await expect(page.locator("[data-screen=club]")).toBeVisible();
});
