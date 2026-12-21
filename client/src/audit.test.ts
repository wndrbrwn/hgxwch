// 게임 UI 고증 점검 (docs/style-guide.md 2.2, 4). 현대 웹 UI의 흔적과 금지어가 들어오면 실패한다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const SRC = join(__dirname);
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const files = walk(SRC).filter((p) => !/\.test\.tsx?$/.test(p) && !p.endsWith("schema.d.ts") && !p.endsWith("audit.test.ts"));
const css = readFileSync(join(SRC, "styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const code = files
  .filter((p) => /\.tsx?$/.test(p))
  .map((p) => ({ p, text: readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "") }));

describe("UI 고증 (style-guide 2.2)", () => {
  it("둥근 모서리, 그림자, 그라데이션, 흐림 효과가 없다", () => {
    expect(css).not.toMatch(/border-radius|box-shadow|text-shadow|drop-shadow|gradient|backdrop-filter|blur\(/);
    for (const { p, text } of code) expect([p, /borderRadius|boxShadow|textShadow|gradient\(/.test(text)]).toEqual([p, false]);
  });

  it("애니메이션과 전환은 단계(steps)로만 움직인다 (부드러운 페이드·슬라이드 금지)", () => {
    const decls = css.match(/(?:^|[;{\s])(?:animation|transition)(?:-timing-function)?\s*:[^;}]+[;}]/g) ?? [];
    for (const d of decls) {
      if (/:\s*none\s*[;}]/.test(d)) continue;
      expect(d, d).toMatch(/steps\(/);
    }
    // transition 속성 이름만 있고 단계 지정이 없는 경우도 막는다
    if (/transition-property/.test(css)) expect(css).toMatch(/transition-timing-function:\s*steps\(/);
  });

  it("투명도로 살그머니 나타나는 효과가 없다 (opacity는 숨김용 0만)", () => {
    for (const m of css.matchAll(/opacity:\s*([^;]+);/g)) expect(m[1]?.trim()).toBe("0");
  });

  it("토스트, 모달, 브라우저 대화상자를 쓰지 않는다", () => {
    for (const { p, text } of code) {
      expect([p, /\b(?:alert|confirm)\(|window\.prompt\(|role="(?:dialog|alertdialog)"|toast|Modal/i.test(text)]).toEqual([p, false]);
    }
  });

  it("현대 아이콘·UI 라이브러리를 쓰지 않는다", () => {
    const pkg = JSON.parse(readFileSync(join(SRC, "..", "package.json"), "utf8")) as { dependencies?: Record<string, string> };
    const deps = Object.keys(pkg.dependencies ?? {});
    expect(deps.filter((d) => /icon|lucide|fontawesome|material|mui|chakra|antd|tailwind|framer|bootstrap/i.test(d))).toEqual([]);
  });
});

describe("게임 텍스트 금지어 (CLAUDE.md 금지 사항)", () => {
  const BANNED = [/\bAI\b/, /\bLLM\b/i, /챗봇/, /인공지능/, /스마트폰/, /카톡/, /와이파이/, /Wi-?Fi/i, /\bGPT\b/i];
  it("화면에 나올 수 있는 소스에 AI 티가 나는 말과 2000년 이후 용어가 없다", () => {
    const hits: string[] = [];
    for (const { p, text } of code) {
      // 식별자와 주석이 아닌 문자열 리터럴·JSX 글자만 본다
      const strings = text.match(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|>[^<>{}\n]+</g) ?? [];
      for (const s of strings) for (const re of BANNED) if (re.test(s)) hits.push(`${p}: ${s}`);
    }
    expect(hits).toEqual([]);
  });
  it("타이틀에도 AI 표기가 없다", () => {
    expect(readFileSync(join(SRC, "..", "index.html"), "utf8")).not.toMatch(/\bAI\b|LLM|챗봇/i);
  });
});
