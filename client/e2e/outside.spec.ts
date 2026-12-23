import { expect, test } from "@playwright/test";
import { goUntil, signup, type } from "./helpers";

// 힘들다는 말에는 실제 상담 안내가 뜬다. 잘리지 않고, 입력줄을 가리지 않고, 닫을 때까지 남는다
test("힘들다는 말을 하면 상담 안내가 화면 위에 남는다", async ({ page }) => {
  await signup(page);
  await goUntil(page, "chat_room", 60_000);
  await type(page, "요즘 진짜 죽고 싶어요");
  const box = page.locator(".outside");
  await expect(box).toContainText("109", { timeout: 15_000 });
  await expect(box).toContainText("1388");
  const [b, s, p] = [(await box.boundingBox())!, (await page.locator(".screen").boundingBox())!, (await page.getByRole("textbox").first().boundingBox())!];
  expect(b.x).toBeGreaterThanOrEqual(s.x - 0.5);
  expect(b.x + b.width).toBeLessThanOrEqual(s.x + s.width + 0.5);
  expect(b.y + b.height).toBeLessThan(p.y);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/vp/outside.png` });
  await box.getByRole("button", { name: "닫기" }).click();
  await expect(box).toHaveCount(0);
});
