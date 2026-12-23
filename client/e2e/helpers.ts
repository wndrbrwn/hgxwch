import { expect, type Page } from "@playwright/test";

export const type = async (page: Page, t: string) => {
  await page.getByLabel("입력").fill(t);
  await page.keyboard.press("Enter");
};
export const screenOf = async (page: Page) => (await page.locator("[data-screen]").first().getAttribute("data-screen")) ?? "";

/** 타이틀을 지나 가입한다. 모뎀 화면까지 */
export async function signup(page: Page) {
  await page.goto("/");
  // 타이틀: 첫 키로 소리를 켜고, 엔터로 접속한다
  await expect(page.locator("[data-screen=title] img.title-logo")).toBeVisible();
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await type(page, "김철수");
  await type(page, "철수");
}

/** 모뎀 화면에서 프롤로그와 테이프 라벨을 다 보고(20초 남짓) 메인 메뉴에 닿는다 */
export const reachMenu = (page: Page) => expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 60_000 });

/**
 * 대화방 쪽으로 한 걸음 간다 (끊겨서 메인 메뉴로 돌아온 때 포함). 지금 화면을 돌려준다.
 * 화면을 읽고 치는 사이에 메뉴가 넘어가면 메인 메뉴의 "1"이 동호회 1번(게시판)이 된다. 그러면 되돌아 나온다
 */
export async function towardRoom(page: Page): Promise<string> {
  const s = await screenOf(page);
  if (s === "main_menu") await type(page, "1");
  if (s === "club") await type(page, "3");
  if (s === "bbs") await type(page, "0");
  return s;
}

export const goUntil = (page: Page, to: string, timeout = 120_000) => expect.poll(() => towardRoom(page), { timeout, intervals: [1000] }).toBe(to);

/**
 * 대화방에서 밤을 보낸다. 밤이 끝나 방(VHS)이 나오면 테이프를 끄고 다음 밤으로.
 * 느린 기계에서는 대화방에 닿기 전에 밤이 다 가기도 한다. 그때는 끊긴 화면에서 넘어간다
 */
export async function passNight(page: Page) {
  let end = "";
  await expect
    .poll(
      async () => {
        end = await towardRoom(page);
        return end === "room_vhs" || end === "cut_off";
      },
      { timeout: 120_000, intervals: [1000] },
    )
    .toBe(true);
  await type(page, end === "cut_off" ? "1" : "0");
  await reachMenu(page);
}
