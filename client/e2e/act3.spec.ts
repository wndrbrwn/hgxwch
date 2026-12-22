import { expect, test, type Page } from "@playwright/test";

const type = async (page: Page, t: string) => {
  await page.getByLabel("입력").fill(t);
  await page.keyboard.press("Enter");
};
const screenOf = async (page: Page) => (await page.locator("[data-screen]").first().getAttribute("data-screen")) ?? "";

/** 대화방에 들어가 밤을 보낸다. 끊기면 다시 들어간다. 밤이 끝나 방(VHS)이 나오면 테이프를 끄고 다음 밤으로 */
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

test("3막 실서버: 넷째 밤 새벽세시가 알려 준 자료실을 0412로 열고 1997년 로그를 본다", async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto("/");
  await expect(page.locator("[data-screen=title] img.title-logo")).toBeVisible();
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await type(page, "김철수");
  await type(page, "철수");
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 20_000 });
  for (let night = 1; night <= 3; night++) await passNight(page);
  // 쪽지함과 대화명은 밤 초반에 본다. 자료실이 열린 뒤에는 밤 끝(VHS)까지 몇 초뿐이다
  await expect
    .poll(
      async () => {
        const s = await screenOf(page);
        if (s === "main_menu") await type(page, "1");
        if (s === "club") await type(page, "3");
        return s;
      },
      { timeout: 60_000, intervals: [500] },
    )
    .toBe("chat_room");
  // 앞서 받은 브릿팝 쪽지(act3 n3 note_from)는 밤이 바뀌어도 쪽지함에 남아 있다
  await type(page, "/쪽지");
  await expect(page.locator("[data-notebox]")).toContainText("브릿팝");
  await type(page, "0");
  await expect(page.locator("[data-notebox]")).toHaveCount(0);
  // ★ 규칙: 대화방에서 /대화명으로 ★을 붙이면 회원 목록의 내 이름이 바뀐다 (판정은 서버)
  await type(page, "/대화명 철수★");
  await expect(page.locator("main")).toContainText("대화명이 철수★(으)로 바뀌었습니다");
  await expect(page.locator("main")).toContainText(/철수★ /);
  // 넷째 밤(n4): 01:10 이후 새벽세시가 자료실 주소를 연다. 대화방에서 기다리다 자료실로 간다
  await expect
    .poll(
      async () => {
        const s = await screenOf(page);
        if (s === "main_menu") await type(page, "1");
        if (s === "club") await type(page, "3");
        return (await page.locator("main").textContent()) ?? "";
      },
      { timeout: 120_000, intervals: [1000] },
    )
    .toContain("비밀번호 0412");
  // 날짜가 멈춘 사람: 새벽세시 말 앞에 [97/12/21 HH:MM]이 찍힌다 (이후 말부터)
  await page.getByRole("button", { name: "뒤로", exact: true }).click();
  await expect(page.locator("[data-screen=club]")).toBeVisible();
  await type(page, "2");
  await expect(page.locator("[data-screen=archive]")).toContainText("새벽세시 자료실");
  const dawnNo = ((await page.locator("[data-screen=archive]").getByText(/\d+\. 새벽세시 자료실/).textContent()) ?? "").split(".")[0]!;
  await type(page, dawnNo.trim());
  await expect(page.locator("main")).toContainText("비밀번호를 입력하세요.");
  await type(page, "0412");
  await expect(page.locator("main")).toContainText("971118.LOG");
  // 목록은 서버가 일상 로그와 섞어 날짜순으로 준다. 번호는 화면에서 읽는다
  const logNo = ((await page.getByText(/\d+\. 971118\.LOG/).textContent()) ?? "").split(".")[0]!;
  await type(page, logNo.trim());
  await expect(page.getByRole("log")).toContainText("[물고기자리]");
});
