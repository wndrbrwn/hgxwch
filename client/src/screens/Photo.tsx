// 자료실 사진.jpg 보기·확대. 그림은 /assets/photos/<id>.png (scripts/gen_photos.mjs, 사람이 나중에 바꾼다).
// 확대는 정한 영역을 픽셀 그대로 키운다 (부드러운 전환 없음). 무엇이 보이는지 글로 설명하지 않는다.
// 어떤 사진이 열렸는지는 서버 unlocked_areas(photo_a2, photo_a3)만 따른다. 단서 판정은 서버 몫.
import { PHOTO } from "../text/archive";

export const PHOTO_DIR = "/assets/photos";
export type PhotoView = "full" | "zoom" | "background";

/** 확대 영역 [x, y, 너비, 높이] (원본 320x240 기준, 4:3). gen_photos.mjs 그림 배치와 맞춘다 */
export const PHOTO_ZOOM: Readonly<Record<string, Partial<Record<PhotoView, [number, number, number, number]>>>> = {
  // 오른쪽 아래 칸 커튼 틈
  photo_a2: { zoom: [236, 126, 80, 60], background: [236, 126, 80, 60] },
  // 얼굴 가운데, 왼쪽(책상과 창)
  photo_a3: { zoom: [156, 72, 160, 120], background: [16, 64, 144, 108] },
};

/** 지금 볼 수 있는 사진 id. 3막 사진이 열렸으면 그것, 아니면 2막 4컷, 둘 다 아니면 없음 */
export function openPhoto(unlocked: readonly string[] | undefined): string | null {
  if (unlocked?.includes("photo_a3")) return "photo_a3";
  if (unlocked?.includes("photo_a2")) return "photo_a2";
  return null;
}

export function Photo({ id, view }: { id: string; view: PhotoView }) {
  const r = view === "full" ? undefined : PHOTO_ZOOM[id]?.[view];
  const [x, y, w] = r ?? [0, 0, 320];
  const k = 320 / w;
  return (
    <div className="photo" role="img" aria-label={PHOTO}>
      <img
        src={`${PHOTO_DIR}/${id}.png`}
        alt=""
        style={{ width: `${320 * k}px`, height: `${240 * k}px`, left: `${-x * k}px`, top: `${-y * k}px` }}
      />
    </div>
  );
}
