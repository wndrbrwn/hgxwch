import { InputTracer, type InputTrace } from "./inputTrace";

const mk = () => {
  const out: InputTrace[] = [];
  return { out, t: new InputTracer((x) => out.push(x), 0) };
};

it("전송 없이 비운 문장은 최장값으로 보낸다", () => {
  const { out, t } = mk();
  t.change("안", 1000);
  t.change("안녕", 1500);
  t.change("안녕하", 2000);
  t.change("안녕", 2200);
  t.change("", 2500);
  expect(out).toHaveLength(1);
  expect(out[0]).toMatchObject({ deleted_text: "안녕하", hesitation_ms: 1000, chars_per_sec: 3 });
});

it("한 글자만 지운 것은 보내지 않는다", () => {
  const { out, t } = mk();
  t.change("ㅋ", 100);
  t.change("", 200);
  expect(out).toHaveLength(0);
});

it("전송하면 지운 문장 없이 속도만 보내고 상태를 비운다", () => {
  const { out, t } = mk();
  t.change("a", 500);
  t.change("ab", 1000);
  t.change("abc", 1500);
  t.send(1600);
  expect(out).toHaveLength(1);
  expect(out[0]?.deleted_text).toBeUndefined();
  expect(out[0]?.hesitation_ms).toBe(500);
  // 전송 직후 이어지는 비움(Prompt가 알림)은 지운 문장이 아니다
  t.change("", 1601);
  expect(out).toHaveLength(1);
});

it("200자를 넘는 문장은 잘라서 보낸다", () => {
  const { out, t } = mk();
  t.change("가".repeat(250), 10);
  t.change("", 20);
  expect(out[0]?.deleted_text).toHaveLength(200);
});
