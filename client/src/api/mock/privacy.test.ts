// 클라이언트 코드(mock 포함)에 content의 비공개 정보가 들어가지 않았는지 검사한다.
// 비공개 값은 실행할 때 content/에서 읽어 비교만 하고, 이 파일에도 적지 않는다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(__dirname, "../../../..");
const srcDir = resolve(root, "client/src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const sources = walk(srcDir)
  .filter((p) => /\.(ts|tsx|css|html)$/.test(p) && !/\.test\.tsx?$/.test(p))
  .map((p) => ({ p, text: readFileSync(p, "utf8") }));

/** truth.yaml real_names의 한글 본명 */
function realNames(): string[] {
  const text = readFileSync(resolve(root, "content/facts/truth.yaml"), "utf8");
  const block = text.split(/^real_names:.*$/m)[1]?.split(/^\S/m)[0] ?? "";
  return [...block.matchAll(/^\s+\w+:\s*([가-힣]{2,4})\s*(?:#|$)/gm)].map((m) => m[1] ?? "");
}

/** 인물 카드의 hides (숨기는 것) 문장 */
function hides(): string[] {
  const dir = resolve(root, "content/characters");
  return readdirSync(dir).flatMap((f) => {
    const m = readFileSync(join(dir, f), "utf8").match(/^hides:\s*"?(.+?)"?\s*$/m);
    return m?.[1] ? [m[1]] : [];
  });
}

describe("클라이언트 코드의 비공개 정보", () => {
  it("검사 대상이 비어 있지 않다", () => {
    expect(realNames().length).toBeGreaterThanOrEqual(7);
    expect(hides().length).toBeGreaterThanOrEqual(5);
    expect(sources.length).toBeGreaterThan(3);
  });

  it("인물 본명이 없다", () => {
    for (const name of realNames()) {
      for (const { p, text } of sources) {
        expect(text.includes(name), `${p}에 본명이 있다`).toBe(false);
      }
    }
  });

  it("숨기는 것 문장이 없다", () => {
    for (const h of hides()) {
      // 앞부분 12자만 같아도 걸린다
      const probe = h.slice(0, 12);
      for (const { p, text } of sources) {
        expect(text.includes(probe), `${p}에 숨기는 것 문장이 있다`).toBe(false);
      }
    }
  });

  it("content/를 직접 불러오지 않는다", () => {
    for (const { p, text } of sources) {
      expect(/from\s+["'][^"']*content\//.test(text), `${p}가 content/를 import한다`).toBe(false);
      expect(/\.ya?ml["']/.test(text), `${p}가 yaml을 불러온다`).toBe(false);
    }
  });

  it("게임 텍스트에 금지 단어(AI, LLM, 챗봇)가 없다", () => {
    for (const { p, text } of sources) {
      if (p.endsWith("schema.d.ts")) continue; // 생성 파일 (명세 설명문)
      expect(/\bAI\b|LLM|챗봇/.test(text), `${p}에 금지 단어가 있다`).toBe(false);
    }
  });
});
