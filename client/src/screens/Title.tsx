// 타이틀. 접속 프로그램을 켠 화면. 첫 키·클릭에서 소리를 켜고 222.MOD를 작게 튼다.
// 그다음 엔터(또는 클릭)로 접속한다. 음악은 끊지 않고 천천히 줄인다.
import { useEffect, useRef, useState } from "react";
import { playMod, unlockAudio } from "../fx/sound";
import { loadSettings, soundGain } from "../game/settings";

export const TITLE_LOGO = "/assets/logo/title_logo.png";
/** 모니터 구석에 붙여 둔 스티커사진 16칸 (style-guide 1.2). 장식이라 읽어 주지 않는다 */
export const TITLE_STICKER = "/assets/logo/sticker16_sheet.png";
export const MUSIC_FADE_SEC = 2;

export function Title(props: { onStart(): void }) {
  const [armed, setArmed] = useState(false);
  const armedRef = useRef(false);
  const stopMusic = useRef<((fadeSec?: number) => void) | null>(null);
  const onStart = useRef(props.onStart);
  onStart.current = props.onStart;

  useEffect(() => {
    const onInput = (e: Event) => {
      if (!armedRef.current) {
        armedRef.current = true;
        setArmed(true);
        if (unlockAudio(soundGain(loadSettings().sound))) stopMusic.current = playMod();
        return;
      }
      if (e instanceof KeyboardEvent && e.key !== "Enter") return;
      stopMusic.current?.(MUSIC_FADE_SEC);
      stopMusic.current = null;
      onStart.current();
    };
    window.addEventListener("keydown", onInput);
    window.addEventListener("pointerdown", onInput);
    return () => {
      window.removeEventListener("keydown", onInput);
      window.removeEventListener("pointerdown", onInput);
    };
  }, []);

  // 화면을 떠나면 음악도 같이 줄인다
  useEffect(() => () => stopMusic.current?.(MUSIC_FADE_SEC), []);

  return (
    <div className="title" data-screen="title">
      <img className="title-logo" src={TITLE_LOGO} alt="HGXWCH" />
      <div> </div>
      {armed ? (
        <div>
          엔터를 누르면 접속합니다<span className="cursor">█</span>
        </div>
      ) : (
        <div className="dim">아무 키나 누르십시오</div>
      )}
      <img className="title-sticker" src={TITLE_STICKER} alt="" aria-hidden="true" />
    </div>
  );
}
