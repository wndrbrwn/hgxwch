// 생성된 타입이 shared/openapi.json과 맞는지 확인한다.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Screen } from "./types";
import { SCREENS } from "./types";

const clientDir = resolve(__dirname, "../..");

describe("API 타입 생성", () => {
  it("schema.d.ts가 shared/openapi.json에서 새로 생성한 것과 같다 (npm run gen:api)", () => {
    const out = join(mkdtempSync(join(tmpdir(), "hgx-")), "schema.d.ts");
    execFileSync(
      "npx",
      ["openapi-typescript", "../shared/openapi.json", "-o", out],
      { cwd: clientDir, stdio: "pipe" },
    );
    const fresh = readFileSync(out, "utf8");
    const committed = readFileSync(join(clientDir, "src/api/schema.d.ts"), "utf8");
    expect(committed).toBe(fresh);
  }, 30_000);

  it("SCREENS가 명세의 screen enum과 일치한다", () => {
    const spec = JSON.parse(
      readFileSync(resolve(clientDir, "../shared/openapi.json"), "utf8"),
    ) as { components: { schemas: { SessionState: { properties: { screen: { enum: Screen[] } } } } } };
    const specScreens = spec.components.schemas.SessionState.properties.screen.enum;
    expect([...SCREENS].sort()).toEqual([...specScreens].sort());
  });
});
