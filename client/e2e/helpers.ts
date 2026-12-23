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

/** 둘째 밤 메인 메뉴에서 별사탕 글을 읽고 주소를 들은 뒤 홈페이지로 간다 */
export async function openHomepage(page: Page) {
  // 별사탕 글을 읽는다
  await type(page, "1");
  await expect(page.locator("[data-screen=club]")).toBeVisible();
  await type(page, "1");
  const bbs = page.locator("[data-screen=bbs]");
  await expect(bbs).toContainText("[1/");
  // 글이 늘면 1쪽 밖으로 밀리므로 찾기로 거른다
  await type(page, "찾기 하수야");
  await expect(bbs).toContainText("하수야 이거 보면");
  const row = bbs.locator("div", { hasText: /^\s*\d+ 하수야 이거 보면/ }).last();
  await expect
    .poll(
      async () => {
        const text = (await bbs.textContent()) ?? "";
        if (text.includes("1004 찍어줘")) return true;
        // 그사이 글이 열렸으면 목록 줄이 없다. 기다리지 않고 다시 본다
        const no = (await row.textContent({ timeout: 500 }).catch(() => "") ?? "").trim().split(" ")[0] ?? "";
        if (no) await type(page, no);
        return false;
      },
      { timeout: 10_000, intervals: [500] },
    )
    .toBe(true);
  await page.getByRole("button", { name: "뒤로", exact: true }).click();
  await page.getByRole("button", { name: "뒤로", exact: true }).click();
  await expect(page.locator("[data-screen=club]")).toBeVisible();
  // 주소는 별사탕이 대화방에서 말해 준다. 들르고 나와서 GO HOME을 친다
  await type(page, "3");
  await expect(page.locator("main")).toContainText("GO HOME", { timeout: 30_000 });
  await page.getByRole("button", { name: "뒤로", exact: true }).click();
  await expect(page.locator("[data-screen=club]")).toBeVisible();
  await expect
    .poll(
      async () => {
        if (await page.locator("[data-screen=homepage]").isVisible()) return true;
        await type(page, "GO HOME ~galaxy");
        return false;
      },
      { timeout: 20_000, intervals: [1500] },
    )
    .toBe(true);
}
