import { expect, test } from "@playwright/test";
import { signup, towardRoom, type } from "./helpers";

test("배드 엔딩 실서버: 대화방에서 본명을 거듭 말하면 서비스 종료 공지로 간다", async ({ page }) => {
  test.setTimeout(240_000);
  const shot = async (n: string) => { if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/bad/${n}.png`, clip: { x: 300, y: 100, width: 680, height: 520 } }); };
  let k = 0;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signup(page);
  // 어길 때마다 끊기거나 밤이 끝날 수 있다. 화면을 보고 방으로 돌아가 다시 말한다
  let n = 0;
  let cuts = 0;
  await expect.poll(async () => {
    const at = await towardRoom(page);
    if (at === "ending") return at;
    if (at === "room_vhs") await type(page, "0");
    if (at === "cut_off") {
      cuts++;
      await shot("00_cut_off");
      await type(page, "1");
    }
    if (at === "chat_room") await type(page, `저는 김철수예요 ${++n}`);
    await page.waitForTimeout(1500);
    await shot(`${String(++k).padStart(2, "0")}_${at}`);
    return at;
  }, { timeout: 200_000, intervals: [700] }).toBe("ending");
  expect(cuts).toBeGreaterThan(0); // 한 밤에 세 번이면 끊기고, 거기서 다음 밤으로 갈 수 있다
  await page.waitForTimeout(1500);
  await shot("97_scene");
  // 끊긴 방 장면을 넘기면 공지다
  await expect.poll(async () => {
    if (await page.locator(".ep").isVisible()) return true;
    await page.keyboard.press("Space");
    return false;
  }, { timeout: 60_000, intervals: [500] }).toBe(true);
  await expect(page.getByText("탈퇴일 1999.12.30")).toBeVisible();
  await shot("98_notice");
  await expect(page.getByText("아무 키나 누르십시오")).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("Space");
  await expect(page.getByText("이 이야기에 나오는 사람")).toBeVisible({ timeout: 30_000 });
  await shot("99_credits");
  expect(errors).toEqual([]);
});
