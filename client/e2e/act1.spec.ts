import { expect, test, type Page } from "@playwright/test";

const type = async (page: Page, t: string) => {
  await page.getByLabel("입력").fill(t);
  await page.keyboard.press("Enter");
};

async function signupAndConnect(page: Page) {
  await page.goto("/");
  // 타이틀: 첫 키로 소리를 켜고, 엔터로 접속한다
  await expect(page.locator("[data-screen=title] img.title-logo")).toBeVisible();
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await type(page, "김철수");
  await type(page, "철수");
  await expect(page.locator("[data-screen=modem]")).toBeVisible();
}

test("1막 실서버: 대화방에서 00:00, 02:22 입장을 차례로 보고 밤이 끝나면 방(VHS)으로 간다", async ({ page }) => {
  await signupAndConnect(page);
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 20_000 });
  await type(page, "1");
  await expect(page.locator("[data-screen=club]")).toBeVisible();
  await type(page, "3");
  await expect(page.locator("[data-screen=chat_room]")).toBeVisible();
  await expect(page.getByRole("log")).toContainText("HGXWCH 님이 입장하셨습니다", { timeout: 30_000 });
  // 01:05 엄마 전화는 절반 확률로 접속을 끊는다(NO CARRIER → 재접속 → 메인 메뉴). 끊기면 다시 대화방으로 들어간다
  await expect
    .poll(
      async () => {
        if (await page.locator("[data-screen=main_menu]").isVisible()) {
          await type(page, "1");
          await expect(page.locator("[data-screen=club]")).toBeVisible();
          await type(page, "3");
        }
        return (await page.locator("main").textContent()) ?? "";
      },
      { timeout: 60_000, intervals: [500] },
    )
    .toMatch(/은하수 님이 (입장|퇴장)하셨습니다|너 본명이 뭐야/);
  // 밤이 끝나면 서버가 방(VHS) 화면으로 넘긴다
  await expect(page.locator("[data-screen=room_vhs]")).toBeVisible({ timeout: 60_000 });
  // 테이프를 틀면 방 영상에 그대로 남아 카운터가 돈다 (서버 상태를 다시 읽어도 대화방으로 돌아가지 않는다)
  await type(page, "1");
  await expect(page.locator("[data-screen=room_vhs]")).toContainText("▶ PLAY 0:00:0", { timeout: 10_000 });
  await page.waitForTimeout(1500);
  await expect(page.locator("[data-screen=room_vhs]")).toBeVisible();
  // 테이프를 끄면 다음 밤으로 넘어가 다시 접속한다
  await type(page, "0");
  await expect(page.locator("[data-screen=modem]")).toBeVisible();
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 30_000 });
});

test("게시판 실서버: 목록에서 글을 열고 찾기로 거른다", async ({ page }) => {
  await signupAndConnect(page);
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 20_000 });
  await type(page, "1");
  await expect(page.locator("[data-screen=club]")).toBeVisible();
  await type(page, "1");
  const bbs = page.locator("[data-screen=bbs]");
  await expect(bbs).toContainText("[1/");
  await type(page, "찾기 런던");
  await expect(bbs).toContainText('"런던" 찾기');
  // 순위는 서버 검색이 정한다. 제목 줄에서 번호를 읽어 연다.
  // 검색 결과가 그려지기 전의 전체 목록에서 번호를 읽지 않도록, 읽은 번호로 열릴 때까지 다시 읽는다
  const row = bbs.locator("div", { hasText: /^\s*\d+ Hi\. 런던 크리스마스/ }).last();
  await expect
    .poll(
      async () => {
        const text = (await bbs.textContent()) ?? "";
        if (text.includes("대필 알바")) return true;
        const no = ((await row.textContent()) ?? "").trim().split(" ")[0] ?? "";
        if (text.includes("찾기") && no) await type(page, no);
        return false;
      },
      { timeout: 10_000, intervals: [300] },
    )
    .toBe(true);
  await type(page, "0");
  await type(page, "0");
  await expect(page.locator("[data-screen=club]")).toBeVisible();
});
