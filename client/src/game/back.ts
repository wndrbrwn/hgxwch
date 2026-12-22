// 뒤로 가기 한 곳. 지금 화면의 입력줄(Prompt)이 뒤로 갈 일을 맡기고, 상태 막대의 [뒤로] 버튼과 Esc가 그것을 부른다.
// 이름 입력처럼 뒤로 갈 곳이 없는 화면은 맡기지 않는다 (버튼이 보이지 않는다).
import { useSyncExternalStore } from "react";

let current: (() => void) | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** 뒤로 갈 일을 맡긴다. 돌려준 함수로 거둔다 (나중에 맡긴 것이 이긴다). */
export function registerBack(fn: () => void): () => void {
  current = fn;
  notify();
  return () => {
    if (current !== fn) return;
    current = null;
    notify();
  };
}

/** 뒤로 간다. 맡긴 일이 없으면 false */
export function triggerBack(): boolean {
  if (!current) return false;
  current();
  return true;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useBackAvailable = () => useSyncExternalStore(subscribe, () => current !== null);
