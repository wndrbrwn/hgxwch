// 확인용 시험판. 게임 화면 밖 위쪽에 밤을 고르는 막대를 둔다. 게임에는 들어가지 않는다.
import { useMemo, useState, type SyntheticEvent } from "react";
import { App } from "../App";
import { TourApiClient, type TourData, type TourPlayer, type TourStop } from "../api/mock/tour";
import { firstTime } from "../game/save";
import recorded from "../api/mock/tour.json";
import { STOPS, TOUR_CLOSE, TOUR_OPEN } from "./stops";
import "./tour.css";

const quiet = (e: SyntheticEvent) => e.stopPropagation();

export function TourApp({ data = recorded as unknown as TourData, speed }: { data?: TourData; speed?: number }) {
  const [at, setAt] = useState<{ stop: TourStop; n: number }>({ stop: "signup", n: 0 });
  const [player, setPlayer] = useState<TourPlayer | null>(null);
  // 눕힌 휴대폰에서는 막대가 화면 윗줄을 가려서 접어 둔다
  const [open, setOpen] = useState(() => window.innerHeight >= 480);
  // 이름을 적은 것만으로 게임을 새로 열지 않게, 고를 때의 이름으로 만든다
  const api = useMemo(
    () => {
      const client = new TourApiClient(data, { stop: at.stop, player: player ?? undefined, speed, onPlayer: setPlayer });
      // 자정에서 시작하면 현관과 걷는 장면은 이미 지나온 것이다
      if (at.stop === "midnight") for (const scene of ["hallway", "walk"]) firstTime(client.id, scene);
      return client;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, at, speed],
  );
  return (
    <>
      {/* 타이틀은 아무 데나 누르면 시작한다. 막대를 누른 것은 게임에 닿지 않게 */}
      <nav className="tour" aria-label={TOUR_OPEN} onPointerDown={quiet} onKeyDown={quiet}>
        <button type="button" onClick={() => setOpen(!open)}>
          {open ? TOUR_CLOSE : TOUR_OPEN}
        </button>
        {open &&
          STOPS.map((s) => (
            <button
              key={s.stop}
              type="button"
              aria-pressed={at.stop === s.stop}
              onClick={(e) => {
                e.currentTarget.blur();
                setAt({ stop: s.stop, n: at.n + 1 });
              }}
            >
              {s.label}
            </button>
          ))}
      </nav>
      <App key={at.n} api={api} title={at.n === 0} />
    </>
  );
}
