// 아직 만들지 않은 화면. 이름과 돌아가기만 있다.
import type { Screen } from "../api/types";
import { useGame } from "../game/GameProvider";
import { Prompt } from "./Prompt";

export function Placeholder(props: { title: string; back: Screen }) {
  const { move } = useGame();
  return (
    <div>
      <div className="hi">{props.title}</div>
      <div> </div>
      <div className="dim">준비 중입니다.</div>
      <div className="dim">0 또는 /나가기 : 이전 화면</div>
      <div> </div>
      <Prompt
        onSubmit={(t) => {
          if (t === "0" || t === "/나가기") void move(props.back);
        }}
      />
    </div>
  );
}
