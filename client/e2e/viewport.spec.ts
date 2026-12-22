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
  // 옆이 좁은 창에서도 [일어나기]가 통신 화면을 덮지 않는다
  await page.setViewportSize({ width: 800, height: 480 });
  await page.waitForTimeout(300);
  const stand = await page.locator(".room-stand").boundingBox();
  const screen = (await page.locator(".screen").boundingBox())!;
  if (stand) expect(stand.x).toBeGreaterThanOrEqual(screen.x + screen.width - 0.5);
  // 휴대폰 화면 자판이 창 아래쪽을 가린 척한다. 입력줄은 가려지지 않아야 한다
  for (const [width, height, seen] of [[390, 844, 510], [844, 390, 160]] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((h) => {
      const vv = window.visualViewport!;
      Object.defineProperty(vv, "height", { configurable: true, get: () => h });
      vv.dispatchEvent(new Event("resize"));
    }, seen);
    await page.waitForTimeout(300);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/vp/kb${width}.png` });
    const line = (await page.getByRole("textbox").first().boundingBox())!;
    expect(line.y, `${width}x${height} 자판`).toBeGreaterThanOrEqual(0);
    expect(line.y + line.height, `${width}x${height} 자판`).toBeLessThanOrEqual(seen + 0.5);
  }
});
