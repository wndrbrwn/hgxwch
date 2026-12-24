import { act, cleanup, render } from "@testing-library/react";
import { Monitor } from "../fx/Monitor";
import { barTitle, BAR_TITLES } from "../text/frame";
import { useSetBarName } from "./barName";

afterEach(cleanup);

function Sub({ name }: { name: string | null }) {
  useSetBarName(name);
  return null;
}
const show = (name: string | null) => <Monitor screen="main_menu" clock={null} intensity={0}><Sub name={name} /></Monitor>;

it("메뉴에서 연 화면의 이름이 막대에 뜨고, 닫으면 메뉴 이름으로 돌아온다", async () => {
  const r = render(show("심심풀이 오목"));
  const bar = () => r.container.querySelector(".bar > span")?.textContent;
  expect(bar()).toBe(barTitle("심심풀이 오목"));
  await act(async () => r.rerender(show(null)));
  expect(bar()).toBe(barTitle(BAR_TITLES.main_menu!));
});
