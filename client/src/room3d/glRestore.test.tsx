import { act, cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { useGlRestore } from "./glRestore";

afterEach(cleanup);

function Probe() {
  const ref = useRef<HTMLCanvasElement>(null);
  const n = useGlRestore(ref);
  return <canvas ref={ref} data-n={n} />;
}

it("그림판을 잃으면 돌려받겠다고 하고, 돌아오면 다시 짓게 한다", () => {
  const { container } = render(<Probe />);
  const cv = container.querySelector("canvas")!;
  const lost = new Event("webglcontextlost", { cancelable: true });
  act(() => void cv.dispatchEvent(lost));
  expect(lost.defaultPrevented).toBe(true);
  expect(cv.dataset.n).toBe("0");
  act(() => void cv.dispatchEvent(new Event("webglcontextrestored")));
  expect(cv.dataset.n).toBe("1");
});
