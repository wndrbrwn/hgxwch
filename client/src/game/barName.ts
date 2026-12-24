// 메뉴 안에서 따로 연 화면(오목, 운세 등)의 이름을 위 막대에 알린다. 서버가 아는 화면(screen)은 그대로 메인 메뉴다.
import { useEffect, useSyncExternalStore } from "react";

let name: string | null = null;
const listeners = new Set<() => void>();
const set = (next: string | null) => {
  name = next;
  listeners.forEach((l) => l());
};

/** 이 화면이 떠 있는 동안 막대에 적을 이름. null이면 원래 이름 */
export function useSetBarName(next: string | null): void {
  useEffect(() => {
    set(next);
    return () => set(null);
  }, [next]);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useBarName = (): string | null => useSyncExternalStore(subscribe, () => name);
