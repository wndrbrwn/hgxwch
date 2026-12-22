import { expect, test, type Page } from "@playwright/test";

const type = async (page: Page, t: string) => {
  await page.getByLabel("입력").fill(t);
  await page.keyboard.press("Enter");
};
const screenOf = async (page: Page) => (await page.locator("[data-screen]").first().getAttribute("data-screen")) ?? "";

async function passNight(page: Page) {
  await expect
    .poll(
      async () => {
        const s = await screenOf(page);
        if (s === "main_menu") await type(page, "1");
        if (s === "club") await type(page, "3");
        return s;
      },
      { timeout: 120_000, intervals: [1000] },
    )
    .toBe("room_vhs");
  await type(page, "0");
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 30_000 });
}

test("4막 실서버: 집에서 PC방으로, 자정 노트북 선택지에서 보내지 않으면 엔딩(서비스 종료 공지)", async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto("/");
  await expect(page.locator("[data-screen=title] img.title-logo")).toBeVisible();
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await type(page, "김철수");
  await type(page, "철수");
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 20_000 });
  for (let night = 1; night <= 4; night++) await passNight(page);
  // 4막: 접속해 있다 보면 20:30에 집을 나서 PC방(오프라인 장면)이 된다
  await expect
    .poll(
      async () => {
        const s = await screenOf(page);
        if (s === "main_menu") await type(page, "1");
        if (s === "club") await type(page, "3");
        return s;
      },
      { timeout: 120_000, intervals: [1000] },
    )
    .toBe("offline");
  await expect(page.locator("main")).toContainText("회사에서 잠깐 들어왔소.", { timeout: 60_000 });
  // 자정: 노트북 선택지
  await expect(page.locator("main")).toContainText("보내지 않는다", { timeout: 180_000 });
  await expect(page.locator("main")).toContainText("SAMPLE NAMES");
  const keep = ((await page.locator("main").getByText(/\d\. 보내지 않는다/).textContent()) ?? "").split(".")[0]!;
  await type(page, keep.trim());
  // 고른 뒤의 장면이 한 줄씩 나오고, 아무 키로 넘기면 2007년 공지로 간다
  await expect(page.locator(".finale")).toContainText("전원을 껐다", { timeout: 30_000 });
  await expect
    .poll(
      async () => {
        if (await page.locator(".ep").isVisible()) return true;
        await page.keyboard.press("Space");
        return false;
      },
      { timeout: 60_000, intervals: [400] },
    )
    .toBe(true);
  await expect(page.locator(".ep")).toContainText("누리넷 서비스 종료 안내");
});
