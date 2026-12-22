import { expect, test } from "@playwright/test";
import { signup } from "./helpers";

// 창 크기가 달라도 통신 화면(640x480)이 잘리지 않고 가운데에 온다
test("작은 창과 휴대폰, 큰 창에서 화면이 잘리지 않는다", async ({ page }) => {
  await signup(page);
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 20_000 });
  for (const [width, height] of [[1920, 1080], [1280, 720], [1024, 600], [800, 480], [844, 390], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(process.env.SHOT_DIR ? 3000 : 300);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/vp/v${width}.png` });
    const r = (await page.locator(".screen").boundingBox())!;
    const at = `${width}x${height}`;
    expect(r.x, at).toBeGreaterThanOrEqual(-0.5);
    expect(r.y, at).toBeGreaterThanOrEqual(-0.5);
    expect(r.x + r.width, at).toBeLessThanOrEqual(width + 0.5);
    expect(r.y + r.height, at).toBeLessThanOrEqual(height + 0.5);
    expect(Math.abs(r.x + r.width / 2 - width / 2), at).toBeLessThan(1);
    expect(Math.abs(r.y + r.height / 2 - height / 2), at).toBeLessThan(1);
  }
});
