// VITE_API_MODE에 따라 클라이언트를 고른다.
// 조건을 import.meta.env로 직접 써야 빌드 때 상수로 접혀서,
// mock 모드가 아니면 mock 코드가 dist에 아예 나오지 않는다.
import type { ApiClient } from "./client";
import { HttpApiClient } from "./http";
import { clearSealed, loadSealed } from "../game/save";

export async function createApiClient(): Promise<ApiClient> {
  if (import.meta.env.VITE_API_MODE === "mock") {
    const { MockApiClient } = await import("./mock/server");
    return new MockApiClient();
  }
  return new HttpApiClient("", undefined, { load: loadSealed, clear: clearSealed });
}

export type { ApiClient } from "./client";
export { ApiError } from "./client";
