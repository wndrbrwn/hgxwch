import { expect, test } from "@playwright/test";
import { passNight, reachMenu, signup, type } from "./helpers";

test("2막 실서버: 다음 밤에 별사탕 글을 읽으면 GO HOME ~galaxy로 홈페이지에 가고, 비밀 게시판은 1004로 열린다", async ({ page }) => {
  test.setTimeout(180_000);
  await signup(page);
  await reachMenu(page);
  // 1막 밤: 대화방에 들어가야 밤이 시작된다. 엄마 전화로 끊기면 다시 들어간다. 밤이 끝나면 방(VHS)
  await passNight(page);
  // 주소를 모르면 없는 주소
  await type(page, "go home ~galaxy");
  await expect(page.locator("main")).toContainText("없는 주소입니다.");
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
  const body = page.locator(".hp-body");
  await expect(body).toContainText("최근 업데이트 12/21");
  await type(page, "6"); // 링크
  await expect(body).toContainText("???");
  await type(page, "4"); // ??? (처음으로, 공지, 글모음, ???)
  await expect(page.locator(".hp-frame")).toContainText("잠긴 페이지입니다.");
  await type(page, "1004");
  await expect(body).toContainText("일곱 집을 찾아갔다. 전부 모른다고 했다.");
  // 방명록에 글을 남긴다. 하룻밤에 하나
  await type(page, "1"); // 처음으로
  await expect(body).toContainText("최근 업데이트 12/21");
  await type(page, "3");
  await expect(body).toContainText("방명록");
  await type(page, "글쓰기");
  await type(page, "잘 보고 갑니다. 또 와도 되요?");
  await expect(body).toContainText("잘 보고 갑니다. 또 와도 되요?");
  await type(page, "글쓰기");
  await type(page, "하나 더");
  await expect(page.locator("main")).toContainText("등록되지 않았습니다.");
});
