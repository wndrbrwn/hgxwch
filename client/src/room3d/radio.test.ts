import { RADIO } from "../text/radio";
import { hissAt, nextOnAir } from "./radio";
import { nightMinutes } from "./strange";

const at = (hhmm: string) => `1999-12-29T${hhmm}:00`;
/** 그 시각에 켜 두면 차례로 들리는 말 */
function listen(night: string, hhmm: string, handle: string | null = "철수", heard: Record<string, number> = {}): string[] {
  const out: string[] = [];
  for (let a = nextOnAir(night, at(hhmm), heard, handle); a; a = nextOnAir(night, at(hhmm), heard, handle)) {
    heard[a.key] = (heard[a.key] ?? 0) + 1;
    out.push(a.text);
  }
  return out;
}

it("시각에 맞는 토막을 차례로 읽고, 들은 줄은 다시 읽지 않는다", () => {
  const heard = {};
  expect(listen("n2", "23:10", "철수", heard)[0]).toContain("새벽에 눈");
  expect(listen("n2", "23:50", "철수", heard)).toEqual([]);
  expect(listen("n2", "00:30", "철수", heard)[0]).toContain("여섯 장");
  expect(listen("n2", "01:57", "철수", heard)).toHaveLength(2);
});

it("방송은 두 시에 끝나고 그다음엔 잡음이다. 넷째 밤 02:22부터는 잡음이 없다", () => {
  for (const n of ["n2", "n3", "n4"]) {
    expect(hissAt(n, at("01:59"))).toBe("thin");
    expect([hissAt(n, at("02:00")), listen(n, "02:10")]).toEqual(["static", []]);
  }
  expect([hissAt("n3", at("02:40")), listen("n3", "02:40")]).toEqual(["static", []]);
  expect(hissAt("n4", at("02:40"))).toBe("none");
  expect(listen("n4", "02:40")).toHaveLength(3);
  expect(hissAt("n1", at("23:30"))).toBe("static");
});

it("셋째 밤에는 내 대화명을 읽는다", () => {
  expect(listen("n3", "00:10", "철수").join()).toContain("'철수'");
  expect(listen("n3", "00:10", null).join()).toContain("'무명씨'");
});

it("토막은 시간 순서이고 겹치지 않는다. 자막 한 줄에 들어간다", () => {
  const m = (t: string) => nightMinutes(`T${t}`);
  for (const [night, list] of Object.entries(RADIO))
    list.forEach((s, i) => {
      if (s.until) expect(m(s.from), night).toBeLessThan(m(s.until));
      const next = list[i + 1];
      if (next) expect(m(s.until!), night).toBeLessThanOrEqual(m(next.from));
      for (const l of s.lines) expect((typeof l === "string" ? l : l("여덟글자대화명임")).length).toBeLessThanOrEqual(42);
    });
});
