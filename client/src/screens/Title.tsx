// 타이틀. 눈 오는 골목을 누가 캠코더로 찍고 있다. 반지하 창 하나에만 모니터 빛이 있다.
// 첫 키·클릭에서 소리를 켜고 222.MOD를 작게 튼다. 그다음 엔터(또는 클릭)로 접속한다. 음악은 끊지 않고 천천히 줄인다.
import * as T from "../text/front";
import { useEffect, useMemo, useRef, useState } from "react";
import { playMod, unlockAudio } from "../fx/sound";
import { loadSettings, soundGain } from "../game/settings";
import { loadAfter, loadSave, nightOf, saveLabel } from "../game/save";
import { alley, LATER } from "../scenes/alley";
import { SceneCanvas } from "../scenes/SceneCanvas";
import { VHS_BLANK } from "../fx/VhsFrame";

export const TITLE_LOGO = "/assets/logo/title_logo.png";
/** 구석에 붙여 둔 스티커사진 16칸 (style-guide 1.2). 장식이라 읽어 주지 않는다 */
export const TITLE_STICKER = "/assets/logo/sticker16_sheet.png";
export const MUSIC_FADE_SEC = 2;
/** 캠코더 시계. 1막이 시작되기 두 분 전에서 출발한다 */
export const TITLE_CLOCK_START = 22 * 3600 + 58 * 60;

export function camcorderTime(sec: number): string {
  // 23:00을 넘기지 않는다. 접속해야 밤이 간다
  const s = Math.min(TITLE_CLOCK_START + Math.floor(sec), 23 * 3600 - 1);
  const p = (n: number) => String(n).padStart(2, "0");
  return `PM ${Math.floor(s / 3600) - 12}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

export function Title(props: { onStart(resume: boolean): void }) {
  const [armed, setArmed] = useState(false);
  const armedRef = useRef(false);
  const stopMusic = useRef<((fadeSec?: number) => void) | null>(null);
  const onStart = useRef(props.onStart);
  onStart.current = props.onStart;
  const [save] = useState(loadSave);
  // 이어할 게임이 있으면 그 밤의 골목, 없고 엔딩을 봤으면 2007년의 골목
  const [after] = useState(() => {
    const e = save ? null : loadAfter();
    return e && LATER[e] ? e : null;
  });
  const scene = useMemo(() => alley(after ? LATER[after] : undefined, save ? nightOf(save.clock) : "n1"), [after, save]);
  const [sec, setSec] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onInput = (e: Event) => {
      // 누르고 있는 키의 반복은 새로 누른 것이 아니다 (첫 엔터가 그대로 접속까지 가지 않게)
      if (e instanceof KeyboardEvent && e.repeat) return;
      if (!armedRef.current) {
        armedRef.current = true;
        setArmed(true);
        if (unlockAudio(soundGain(loadSettings().sound))) stopMusic.current = playMod();
        return;
      }
      const fresh = e instanceof KeyboardEvent && e.code === "KeyN" && save !== null;
      if (e instanceof KeyboardEvent && e.key !== "Enter" && !fresh) return;
      stopMusic.current?.(MUSIC_FADE_SEC);
      stopMusic.current = null;
      onStart.current(save !== null && !fresh);
    };
    window.addEventListener("keydown", onInput);
    window.addEventListener("pointerdown", onInput);
    return () => {
      window.removeEventListener("keydown", onInput);
      window.removeEventListener("pointerdown", onInput);
    };
  }, [save]);

  // 화면을 떠나면 음악도 같이 줄인다
  useEffect(() => () => stopMusic.current?.(MUSIC_FADE_SEC), []);

  return (
    <div className="title" data-screen="title">
      <SceneCanvas def={scene} className="title-scene" label={T.ALLEY} fallback={<img className="title-scene" src={VHS_BLANK} alt="" />} />
      <div className="title-front">
        <div className="title-osd" aria-hidden="true">
          <span>▶ PLAY</span>
          <span>SP</span>
        </div>
        <img className="title-logo" src={TITLE_LOGO} alt="HGXWCH" />
        <div className="title-osd title-osd-low">
          <span aria-hidden="true">{after ? "2007" : `${camcorderTime(sec)}\n1999.12.${save ? 26 + Number(nightOf(save.clock)[1]) : 27}`}</span>
          {armed ? (
            <span className="title-press">
              {save ? T.resumeOrNew(saveLabel(save)) : T.PRESS_ENTER}
              <span className="cursor">█</span>
            </span>
          ) : (
            <span className="title-press">{T.PRESS_ANY}</span>
          )}
        </div>
        <img className="title-sticker" src={TITLE_STICKER} alt="" aria-hidden="true" />
      </div>
    </div>
  );
}
