import { expect, test } from "@playwright/test";
import { goUntil, passNight, signup, type } from "./helpers";

test("4막 실서버: 집에서 PC방으로, 자정 노트북 선택지에서 보내지 않으면 엔딩(서비스 종료 공지)", async ({ page }) => {
  test.setTimeout(600_000);
  await signup(page);
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 20_000 });
  for (let night = 1; night <= 4; night++) await passNight(page);
  // 4막: 접속해 있다 보면 20:30에 집을 나서 PC방(오프라인 장면)이 된다
  await goUntil(page, "offline", 120_000);
  await expect(page.locator("main")).toContainText("회사에서 잠깐 들어왔소.", { timeout: 60_000 });
  // 마주 앉은 자리에서도 힘들다는 말에는 실제 상담 안내가 뜬다
  await type(page, "저 그냥 죽고 싶어요");
  const help = page.locator(".outside");
  await expect(help).toContainText("109", { timeout: 15_000 });
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/vp/outside4.png` });
  await help.getByRole("button", { name: "닫기" }).click();
  await expect(help).toHaveCount(0);
  // 자정: 노트북 선택지
  await expect(page.locator("main")).toContainText("보내지 않는다", { timeout: 180_000 });
  await expect(page.locator("main")).toContainText("SAMPLE NAMES");
  // 고르기 전에 창을 새로 고쳐도 이어서 접속하면 선택지가 그대로 있다
  await page.reload();
  await expect(page.locator("[data-screen=title] img.title-logo")).toBeVisible();
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-screen=offline]")).toContainText("보내지 않는다", { timeout: 30_000 });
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
