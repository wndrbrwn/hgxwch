// 4막 오프라인 장면에서 클라이언트가 고르는 VHS 정지 화면.
// 서버가 보내는 vhs_still(입구, 빈자리, 수첩)이 먼저다. 그 사이에는 말하는 사람의 뒷모습·손을 보여 주고,
// 23번 자리(slow_turn)와 정전 뒤 노트북(screen: laptop), 집을 나설 때(screen: transition_to_vhs)는 그 장면 그림으로 바꾼다.
// 3D를 못 쓰면 같은 장면을 찍어 둔 그림(scripts/gen_stills.mjs)을 보인다. 얼굴은 어느 그림에도 없다.
import { HANDLE } from "./handles";
import type { Stage } from "./state";

/** 확대해 볼 수 있는 정지 화면 → 서버에 보낼 확대 부위. 확대 결과(단서)는 서버가 정한다 */
export const STILL_ZOOM: Readonly<Record<string, string>> = { notebook_page: "corner" };

/** 오프라인에서 말한 사람의 대화명 → 그 사람 자리 그림 (act4.yaml offline_cast: 뒷모습, 손, 모니터 불빛) */
export const SPEAKER_STILLS: Readonly<Record<string, string>> = {
  [HANDLE.sysop]: "sysop_back",
  [HANDLE.britpop]: "britpop_back",
  [HANDLE.byeolsatang]: "byeolsatang_back",
  [HANDLE.dawn3am]: "dawn3am_back",
  [HANDLE.eunhasu]: "eunhasu_hands",
  [HANDLE.owner]: "counter_desk",
};

/** 집을 나설 때의 현관 */
export const HALLWAY = "home_hallway";

/** screen step 이름 → 그 장면 그림 */
export const SCREEN_STILLS: Readonly<Record<string, string>> = {
  transition_to_vhs: HALLWAY,
  laptop: "laptop_dark",
  // 0000이 노트북을 연다 (ev_mod_names). 샘플 이름 칸은 list_reveal이 띄운다
  tracker_view: "tracker_laptop",
};

/** 빈자리. 이 그림이 처음 오면 입구에서 자리까지 걷는다 */
export const WALK_STILL = "chulgeun_seat";

/** 자정 뒤 전기가 들어오는 이벤트 (act4 ev_after_midnight)와 그때 보이는 자리. 23번 자리는 다시 비추지 않는다 */
export const LIGHTS_BACK_EVENT = "ev_after_midnight";
export const LIGHTS_BACK_STILL = "counter_desk";
export const LIGHTS_BACK_SOUND_SEC = 8;

/** 엔딩 D: 카운터 전화로 그 번호를 누를 때 (mc_page) */
export const PHONE_STILL = "counter_phone";

/** 23:50 (ev_last_log): 누가 보낸 줄(screen_insert의 from_id)이 끼어들 때, 아직 열려 있는 노트북 대화방 */
export const LAST_LOG_STILL = "laptop_lit";

/** 오프라인에서 규칙 노트(/규칙)를 덮고 돌아왔을 때, 책상에 펼쳐 둔 노트 */
export const RULE_NOTE_STILL = "rule_note_desk";

/** 23번 자리 뒷모습이 고개를 돌리는 동안 (slow_turn) */
export const TURN_STILL = "seat_23_back";

/** 정지 화면을 id로 바꾼다. 이미 그 그림이면 그대로 (같은 그림을 다시 띄우지 않는다) */
export function showStill(stage: Stage, id: string, logAt: number): Stage {
  if (stage.still?.id === id) return stage;
  return { ...stage, still: { id, n: (stage.still?.n ?? 0) + 1, logAt } };
}

/**
 * 말한 사람 그림으로 바꿀지. 확대할 수 있는 그림(수첩)이 떠 있거나, 23번 자리·정전 뒤에는 바꾸지 않는다.
 * 아는 대화명이 아니면 그대로.
 */
export function speakerStill(stage: Stage, handle: string, logAt: number): Stage {
  const id = SPEAKER_STILLS[handle];
  if (!id || stage.turn || stage.laptop.on) return stage;
  if (stage.still && STILL_ZOOM[stage.still.id]) return stage;
  return showStill(stage, id, logAt);
}
