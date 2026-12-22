import { expect, test } from "@playwright/test";
import { goUntil, passNight, signup, towardRoom, type } from "./helpers";

test("3막 실서버: 넷째 밤 새벽세시가 알려 준 자료실을 0412로 열고 1997년 로그를 본다", async ({ page }) => {
  test.setTimeout(600_000);
  await signup(page);
  await expect(page.locator("[data-screen=main_menu]")).toBeVisible({ timeout: 20_000 });
  for (let night = 1; night <= 3; night++) await passNight(page);
  // 쪽지함과 대화명은 밤 초반에 본다. 자료실이 열린 뒤에는 밤 끝(VHS)까지 몇 초뿐이다
  await goUntil(page, "chat_room", 60_000);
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
        await towardRoom(page);
        return (await page.locator("main").textContent()) ?? "";
      },
      { timeout: 120_000, intervals: [1000] },
    )
    .toContain("비밀번호 0412");
  // 서버 시계는 이벤트 스트림이 열려 있을 때만 간다. 자료실을 보는 사이 밤이 끝나지 않게 스트림을 막고 이어서 접속한다
  await page.route("**/events", (r) => r.fulfill({ status: 200, contentType: "text/event-stream", body: ": \n\n" }));
  await page.reload();
  await expect(page.locator("[data-screen=title] img.title-logo")).toBeVisible();
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-screen=chat_room]")).toBeVisible({ timeout: 20_000 });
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
