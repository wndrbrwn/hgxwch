// VHS 화면 틀. 사람이 만든 vhs/ 이미지 위에 vhs_overlay.css(.vhs)의 주사선·잡음을 얹는다.
// 화면 구석 글자(OSD)는 비디오 데크 표시처럼 왼쪽 위에 둔다.
import type { ReactNode } from "react";

export const VHS_DIR = "/assets/vhs";
export const VHS_BLANK = `${VHS_DIR}/crt_blank.png`;
export const VHS_TRACKING = `${VHS_DIR}/tracking_error.png`;

export function VhsFrame(props: { tracking?: boolean; children?: ReactNode }) {
  return (
    <div className="vhs-frame">
      <img src={props.tracking ? VHS_TRACKING : VHS_BLANK} alt="" />
      <div className="vhs" />
      {props.children != null && <div className="vhs-osd">{props.children}</div>}
    </div>
  );
}
