// 게임 밖 안내. 플레이어가 정말 힘들다는 말을 했을 때 서버가 보내는 실제 상담 전화 안내다.
// 대화 줄에만 두면 금방 밀려 올라가므로, 직접 닫을 때까지 어느 화면에서든 맨 위에 붙여 둔다. 효과를 걸지 않는다.
import { CLOSE } from "../text/frame";
import { useGame } from "../game/GameProvider";

export function OutsideNotice() {
  const { state, closeOutside } = useGame();
  if (!state.outside) return null;
  return (
    <div className="outside" role="alert">
      <div>{state.outside}</div>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={closeOutside}>
        {CLOSE}
      </button>
    </div>
  );
}
