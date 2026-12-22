import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// 본문 글꼴(neodgm)에 없는 기호는 보조 비트맵 글꼴로 그린다. 사용자 PC 글꼴로 대신 그려지면 화면 결이 깨진다
it("본문 글꼴을 쓰는 곳마다 보조 기호 글꼴이 바로 뒤에 온다", () => {
  const css = readFileSync(join(__dirname, "styles.css"), "utf8");
  const stacks = css.match(/"NeoDunggeunmo",[^;]*;/g) ?? [];
  expect(stacks.length).toBeGreaterThan(0);
  for (const s of stacks) expect(s).toContain('"NeoDunggeunmo", "HgxSymbols"');
  expect(css).toMatch(/unicode-range: U\+203B, U\+2605/);
  expect(existsSync(join(__dirname, "../public/assets/fonts/hgx_symbols.woff2"))).toBe(true);
});
