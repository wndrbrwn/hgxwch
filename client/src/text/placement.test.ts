import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const SRC = join(__dirname, "..");
/** 화면에 보이는 문구를 두지 않는 폴더. 그림 속 간판 글자(scenes, room3d/textures)는 그리는 코드 옆에 둔다 */
const FOLDERS = ["screens", "fx", "game", "homepage", "room3d"];
/** 문구가 아니라 자료인 것: 글 파일 본문, 회원 대화명, 벽과 물건에 그리는 글자 */
const DATA = new Set(["game/textFiles.ts", "game/handles.ts", "room3d/textures.ts"]);
/** 플레이어에게 보이지 않는 것: 개발 오류, 글꼴을 불러올 때 쓰는 한 글자 */
const HIDDEN = /new Error\(|fonts\??\.load/;

/** 주석을 지운다. 문자열 안의 //(주소)는 한글이 없으므로 같이 잘려도 상관없다 */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/\/\/.*$/gm, "");

it("화면에 보이는 문구는 src/text에만 있다", () => {
  const found: string[] = [];
  for (const dir of FOLDERS)
    for (const f of readdirSync(join(SRC, dir))) {
      const name = `${dir}/${f}`;
      if (!/\.tsx?$/.test(f) || f.includes(".test.") || DATA.has(name)) continue;
      code(readFileSync(join(SRC, name), "utf8"))
        .split("\n")
        .forEach((l, i) => /[가-힣]/.test(l) && !HIDDEN.test(l) && found.push(`${name}:${i + 1} ${l.trim()}`));
    }
  expect(found).toEqual([]);
});
