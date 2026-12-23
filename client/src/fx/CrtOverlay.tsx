// CRT 오버레이. WebGL을 못 쓰면(또는 강도 0이면) 아무것도 그리지 않는다.
import { useEffect, useRef } from "react";
import { crtParams, FRAG, GLASS_BARREL, monitorParams, SCREEN_H, SCREEN_W, VERT } from "./crt";

const FRAME_MS = 1000 / 30; // 잡음은 30fps면 충분하다. 부하를 낮춰 본 화면 60fps를 지킨다.

export function CrtOverlay(props: { intensity: number; scale?: number; creep?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // 강도가 바뀌어도 GL을 다시 만들지 않고 매 프레임 값만 읽는다 (서서히 올리는 연출용)
  const live = useRef(props.intensity);
  live.current = props.intensity;
  const scale = useRef(props.scale);
  scale.current = props.scale;
  const creep = useRef(0);
  creep.current = props.creep ?? 0;
  const on = props.intensity > 0;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !on) return;
    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: false, antialias: false });
    if (!gl) return;
    const sh = (type: number, src: string) => {
      const o = gl.createShader(type)!;
      gl.shaderSource(o, src);
      gl.compileShader(o);
      return o;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return; // 실패하면 효과 없이 둔다
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const uScan = u("scan"), uVig = u("vig"), uNoise = u("noise"), uFlick = u("flick"), uBarrel = u("barrel"), uCreep = u("creep");
    gl.uniform2f(u("res"), canvas.width, canvas.height);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const tUni = u("time");

    let raf = 0;
    let last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (document.hidden || now - last < FRAME_MS) return;
      last = now;
      const P = crtParams(live.current);
      gl.uniform1f(uScan, P.scanline);
      gl.uniform1f(uVig, P.vignette);
      gl.uniform1f(uNoise, P.noise);
      gl.uniform1f(uFlick, P.flicker);
      gl.uniform1f(uCreep, creep.current);
      gl.uniform1f(uBarrel, Math.max(GLASS_BARREL, monitorParams(live.current, scale.current).barrel));
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(tUni, now / 1000);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [on]);

  // 화면 640x480과 바깥 줄 10px까지 유리 한 장으로 덮는다. 입력은 가리지 않는다.
  return <canvas ref={ref} className="crt-overlay" width={SCREEN_W + 20} height={SCREEN_H + 20} aria-hidden="true" />;
}
