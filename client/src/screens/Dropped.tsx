// 화면을 그리다 오류가 나면 빈 화면 대신 끊긴 통신 화면을 보인다. 아무 키나 누르면 다시 열고, 저장된 자리로 이어 접속한다.
import * as T from "../text/front";
import { Component, type ReactNode } from "react";

const reload = () => window.location.reload();

export class Dropped extends Component<{ children: ReactNode; onRetry?: () => void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  private retry = (e: Event) => {
    if (e instanceof KeyboardEvent && e.repeat) return;
    (this.props.onRetry ?? reload)();
  };
  private unlisten = () => {
    window.removeEventListener("keydown", this.retry);
    window.removeEventListener("pointerdown", this.retry);
  };
  // 처음 그릴 때 깨져도, 그리다 깨져도 한 번 불린다
  override componentDidCatch(err: unknown) {
    console.error(err);
    window.addEventListener("keydown", this.retry);
    window.addEventListener("pointerdown", this.retry);
  }
  override componentWillUnmount() {
    this.unlisten();
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="dropped" role="alert">
        <div>NO CARRIER</div>
        <div> </div>
        <div>
          {T.RECONNECT}<span className="cursor">█</span>
        </div>
      </div>
    );
  }
}
