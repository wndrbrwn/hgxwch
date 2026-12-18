// VITE_API_MODE에 따라 클라이언트를 고른다.
// mock은 동적 import라서 mock 모드가 아니면 번들에 들어가지 않는다.
import type { ApiClient } from "./client";
import { HttpApiClient } from "./http";

export async function createApiClient(
  mode: string | undefined = import.meta.env.VITE_API_MODE,
): Promise<ApiClient> {
  if (mode === "mock") {
    const { MockApiClient } = await import("./mock/server");
    return new MockApiClient();
  }
  return new HttpApiClient();
}

export type { ApiClient } from "./client";
export { ApiError } from "./client";
