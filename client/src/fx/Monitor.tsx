// 모니터 틀. 640x480 통신 화면을 각진 테두리 안에 두고, 창에 맞춰 키워 가운데에 놓는다.
// 곡면·번짐·색 번짐은 SVG 필터로 화면 자체에 건다. 줄무늬·잡음·가장자리는 CrtOverlay가 그 위에 덮는다.
// 효과 강도 0이면 평평한 화면이 된다. 전환 애니메이션은 쓰지 않는다 (style-guide 2.2).
import { useBarName } from "../game/barName";
import { BACK, BAR_BACK, BAR_TITLES, barTitle, WAITING } from "../text/frame";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Screen } from "../api/types";
import { CrtOverlay } from "./CrtOverlay";
import { barrelMap, displacementScale, fitScale, keyboardFrame, monitorParams, SCREEN_H, SCREEN_W } from "./crt";
import { triggerBack, useBackAvailable } from "../game/back";
import { barCountdown } from "../game/y2k";

/** 막대 오른쪽 시각. 게임 시계(YYYY-MM-DDTHH:MM:SS)에서 HH:MM만. 없으면 빈칸 표시. */
export function barClock(clock: string | null | undefined): string {
  const m = clock ? /T(\d\d):(\d\d)/.exec(clock) : null;
  return m ? `${m[1]}:${m[2]}` : "--:--";
}

function useViewportScale(): number {
  const [scale, setScale] = useState(() => (typeof window === "undefined" ? 1 : fitScale(window.innerWidth, window.innerHeight)));
  useEffect(() => {
    const on = () => setScale(fitScale(window.innerWidth, window.innerHeight));
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return scale;
}

/** 휴대폰 화면 자판이 창을 가린 동안 모니터를 옮겨 둘 자리 */
function useKeyboardFrame(scale: number): { top: number; height: number } | null {
  const [frame, setFrame] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const on = () => {
      const f = keyboardFrame({ top: vv.offsetTop, height: vv.height, zoom: vv.scale }, window.innerHeight, scale);
      setFrame((was) => (was?.top === f?.top && was?.height === f?.height ? was : f));
    };
    on();
    vv.addEventListener("resize", on);
    vv.addEventListener("scroll", on);
    return () => {
      vv.removeEventListener("resize", on);
      vv.removeEventListener("scroll", on);
    };
  }, [scale]);
  return frame;
}

/** 곡면 변위 지도를 PNG data URL로. 캔버스가 없는 환경(테스트)에서는 null. */
function useBarrelMapUrl(k: number): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (k <= 0) return setUrl(null);
    const c = document.createElement("canvas");
    c.width = SCREEN_W;
    c.height = SCREEN_H;
    const ctx = c.getContext?.("2d");
    if (!ctx) return setUrl(null);
    const img = ctx.createImageData(SCREEN_W, SCREEN_H);
    img.data.set(barrelMap(k));
    ctx.putImageData(img, 0, 0);
    setUrl(c.toDataURL("image/png"));
  }, [k]);
  return url;
}

/** 내용이 늘어나면 맨 아래로 내린다. 사용자가 위로 올려 읽는 중이면 건드리지 않는다. */
export function useStickToBottom(ref: React.RefObject<HTMLElement | null>, start: "bottom" | "top" = "bottom") {
  const pinned = useRef(start === "bottom");
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof MutationObserver === "undefined") return;
    const onScroll = () => {
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    };
    const mo = new MutationObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
    // 처음 열 때 이미 있던 줄도 맨 아래부터 보여 준다 (밤 끝 독백 같은 마지막 줄이 가려지지 않게)
    if (pinned.current) el.scrollTop = el.scrollHeight;
    el.addEventListener("scroll", onScroll);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      mo.disconnect();
      el.removeEventListener("scroll", onScroll);
    };
  }, [ref]);
}

/**
 * 맨 아래로 붙은 스크롤 칸에서 맨 윗줄이 반만 잘려 보이지 않게, 칸 높이를 줄 높이로 나눈 나머지만큼 아래 여백을 둔다.
 * 통신 화면은 줄 단위로 그려지므로 보이는 줄은 늘 온전해야 한다. 줄 높이는 글꼴 줄 간격(16px × 1.25 = 20px)을 읽는다.
 */
export function wholeLinePad(clientHeight: number, linePx: number): number {
  if (!(linePx > 0) || !(clientHeight > 0)) return 0;
  return Math.round(clientHeight) % Math.round(linePx);
}

function useWholeLines(ref: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const atBottom = () => el.scrollTop > 0 && el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    // 칸이 줄어든 다음에는 맨 아래였는지 알 수 없다. 스크롤될 때마다 적어 둔 것을 본다 (줄기만 해서는 scroll이 오지 않는다)
    let pinned = atBottom();
    const onScroll = () => {
      pinned = atBottom();
    };
    el.addEventListener("scroll", onScroll);
    const fit = () => {
      el.style.paddingBottom = `${wholeLinePad(el.clientHeight, parseFloat(getComputedStyle(el).lineHeight))}px`;
      if (pinned) el.scrollTop = el.scrollHeight;
    };
    fit();
    const ro = new ResizeObserver(fit);
    // 여백을 바꾸면 안쪽 크기가 변해 다시 불린다. 여백과 상관없는 바깥 크기만 본다
    ro.observe(el, { box: "border-box" });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", onScroll);
    };
  }, [ref]);
}

/** PageUp/PageDown 한 번에 넘길 거리: 보이는 줄 수에서 한 줄을 남기고 줄 단위로 */
export function pageStep(clientHeight: number, linePx: number): number {
  if (!(linePx > 0)) return Math.max(0, clientHeight);
  return Math.max(1, Math.floor(clientHeight / linePx) - 1) * linePx;
}

/** 입력줄에 글자를 치는 중에도 PageUp/PageDown으로 이 칸을 위아래로 넘긴다 (지나간 대화·편지 앞줄 다시 보기) */
export function usePageKeys(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = ref.current;
      if (!el || (e.key !== "PageUp" && e.key !== "PageDown")) return;
      if (el.scrollHeight <= el.clientHeight) return; // 넘칠 때만 (안 넘치는 바깥 칸은 가만히)
      e.preventDefault();
      const step = pageStep(el.clientHeight, parseFloat(getComputedStyle(el).lineHeight));
      el.scrollTop += e.key === "PageUp" ? -step : step;
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [ref]);
}

/** 새 줄이 오면 맨 아래로 따라가는 스크롤 칸. 칸이 다시 그려질 때(겹친 화면을 닫고 돌아올 때) 함께 다시 붙는다 */
export function ScrollPane(props: { className?: string; label?: string; role?: string; start?: "bottom" | "top"; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useStickToBottom(ref, props.start);
  useWholeLines(ref);
  usePageKeys(ref);
  return (
    <div ref={ref} className={props.className} role={props.role} aria-label={props.label}>
      {props.children}
    </div>
  );
}

export function Monitor(props: { screen?: Screen | null; clock?: string | null; bill?: string; intensity: number; creep?: number; children: ReactNode }) {
  const scale = useViewportScale();
  const lifted = useKeyboardFrame(scale);
  const p = monitorParams(props.intensity, scale);
  const mapUrl = useBarrelMapUrl(p.barrel);
  const fid = `crt-${useId().replace(/:/g, "")}`;
  const term = useRef<HTMLElement>(null);
  useStickToBottom(term);
  usePageKeys(term);
  const curved = p.barrel > 0 && mapUrl !== null;
  const opened = useBarName();
  const base = props.screen === undefined ? WAITING : props.screen ? BAR_TITLES[props.screen] : undefined;
  const title = base === undefined ? undefined : (opened ?? base);

  return (
    <div className="monitor" style={lifted ? { top: lifted.top, height: lifted.height, bottom: "auto", overflow: "visible" } : undefined}>
      <div className={`bezel${title !== undefined || props.screen === "ending" ? " lit" : ""}`} style={{ transform: `scale(${scale})` }}>
        <div className="screen" style={curved ? { filter: `url(#${fid})` } : undefined}>
          {title !== undefined && (
            <div className="bar">
              <span aria-hidden="true">{barTitle(title)}</span>
              <span className="bar-right">
                <BackButton />
                {props.bill && <span>{props.bill}</span>}
                {barCountdown(props.clock) && <span aria-hidden="true">{barCountdown(props.clock)}</span>}
                <span aria-hidden="true">{barClock(props.clock)}</span>
              </span>
            </div>
          )}
          <main ref={term} className={`term${title !== undefined ? " with-bar" : ""}${props.screen === "offline" || props.screen === "room_vhs" ? " tape-bg" : ""}`}>
            {props.children}
          </main>
        </div>
        <CrtOverlay intensity={props.intensity} scale={scale} creep={props.creep} />
      </div>
      {curved && (
        <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
          <filter
            id={fid}
            x="0"
            y="0"
            width={SCREEN_W}
            height={SCREEN_H}
            filterUnits="userSpaceOnUse"
            primitiveUnits="userSpaceOnUse"
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur in="SourceGraphic" stdDeviation={`${p.blurPx} 0`} result="soft" />
            {/* 색 번짐: 빨강 채널은 왼쪽, 파랑 채널은 오른쪽으로 밀어 다시 더한다 */}
            <feColorMatrix in="soft" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r0" />
            <feOffset in="r0" dx={-p.fringePx} dy="0" result="r" />
            <feColorMatrix in="soft" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g" />
            <feColorMatrix in="soft" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b0" />
            <feOffset in="b0" dx={p.fringePx} dy="0" result="b" />
            <feComposite in="r" in2="g" operator="arithmetic" k2="1" k3="1" result="rg" />
            <feComposite in="rg" in2="b" operator="arithmetic" k2="1" k3="1" result="rgb" />
            <feImage href={mapUrl} x="0" y="0" width={SCREEN_W} height={SCREEN_H} preserveAspectRatio="none" result="map" />
            <feDisplacementMap in="rgb" in2="map" scale={displacementScale(p.barrel)} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      )}
    </div>
  );
}

/** 상태 막대의 [뒤로] 버튼. 지금 화면에 뒤로 갈 곳이 있을 때만 보인다 (Esc와 같다). */
function BackButton() {
  const available = useBackAvailable();
  if (!available) return null;
  return (
    <button
      type="button"
      className="bar-back"
      aria-label={BACK}
      // 누르는 순간 입력줄에서 포커스를 뺏지 않는다
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => triggerBack()}
    >
      {BAR_BACK}
    </button>
  );
}
