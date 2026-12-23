import { expect, test } from "@playwright/test";
import { goUntil, signup, type } from "./helpers";

// 전화 요금과 NO CARRIER. 서버가 보낼 patch를 응답 앞에 끼워 넣어, 상태 줄이 넘치지 않고 대화가 이어지는지 본다
test("전화 요금이 상태 줄에 오르고, NO CARRIER 뒤에도 대화방에 남는다", async ({ page }) => {
  // 밤의 이야기는 흘려보내지 않는다. 1막에는 우연히 접속이 끊겨 메뉴로 돌아가는 일이 있어, 느린 기계에서는 그것이 먼저 온다
  await page.route("**/events", () => {});
  await signup(page);
  await goUntil(page, "chat_room", 60_000);
  let line = { units: 88, state: "open" };
  await page.route("**/messages", async (route) => {
    const patch = { type: "state_patch", patch: { line, game_clock: "1999-12-31T23:10:00" } };
    await route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(patch)}\n\n` });
  });
  await type(page, "안녕하세요");
  await expect(page.locator(".bar")).toContainText("전화 3,960원");
  // 한 줄에 들어간다 (제목·뒤로·요금·카운트다운·시계)
  const [bar, right] = [(await page.locator(".bar").boundingBox())!, (await page.locator(".bar-right").boundingBox())!];
  expect(right.x + right.width).toBeLessThanOrEqual(bar.x + bar.width + 0.5);
  expect(right.height).toBeLessThanOrEqual(bar.height + 0.5);
  line = { units: 89, state: "no_carrier" };
  await type(page, "들려요?");
  await expect(page.getByRole("log")).toContainText("NO CARRIER", { timeout: 30_000 });
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/vp/phone.png` });
  await type(page, "아직 있어요");
  await expect(page.getByRole("log")).toContainText("아직 있어요");
  await expect(page.locator("[data-screen=chat_room]")).toBeVisible();
});
