import { Component, createRef, type ReactNode } from "react";
import { initAnalytics, trackException } from "../features/analytics/analytics";
import { EDITIONS } from "../features/editions/registry";
import type { EditionRegistry } from "../features/editions/types";
import { ISSUES_URL, X_ACCOUNT, X_ACCOUNT_URL } from "../features/game/contactLinks";
import { getBrowserStorage } from "../features/game/store/browserStorage";
import { reloadPage } from "./reloadPage";

interface RenderErrorBoundaryProps {
  readonly children: ReactNode;
  readonly editions?: EditionRegistry;
  readonly onReload?: () => void;
}

interface RenderErrorBoundaryState {
  readonly failed: boolean;
}

/** Whether any edition has a stored game. Not validated: the title screen reports an unusable save after the reload. */
function hasStoredSave(editions: EditionRegistry): boolean {
  const storage = getBrowserStorage();
  try {
    return editions.some((edition) => Boolean(storage?.getItem(edition.saveKey)));
  } catch {
    return false;
  }
}

/** Fixed text on purpose: it must not depend on the state or data that just failed to render. */
function RenderErrorScreen({ headingRef, saved, onReload }: {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  saved: boolean;
  onReload: () => void;
}): React.JSX.Element {
  return (
    <main className="render-error" aria-labelledby="render-error-title">
      <div className="render-error__card">
        <h1 ref={headingRef} id="render-error-title" tabIndex={-1}>画面を表示できませんでした</h1>
        <p>エラーが起きたため、ゲームを止めました。</p>
        <p>{saved
          ? <>セーブは残っています。再読み込みして<span className="render-error__phrase">「つづきから」</span>を選ぶと、途中から遊べます。</>
          : "再読み込みすると、タイトル画面に戻ります。"}</p>
        <button type="button" className="button-primary render-error__reload" onClick={onReload}>再読み込み</button>
        <p className="render-error__contact">
          何度も起きるときは、<a className="render-error__phrase" href={ISSUES_URL} target="_blank" rel="noopener noreferrer">GitHub Issues</a> か <a className="render-error__phrase" href={X_ACCOUNT_URL} target="_blank" rel="noopener noreferrer">X @{X_ACCOUNT}</a> で知らせてください。
        </p>
      </div>
    </main>
  );
}

/** Last resort for an exception thrown while rendering or in an effect: React would otherwise leave a blank page. */
export class RenderErrorBoundary extends Component<RenderErrorBoundaryProps, RenderErrorBoundaryState> {
  override state: RenderErrorBoundaryState = { failed: false };
  private readonly headingRef = createRef<HTMLHeadingElement>();
  private reported = false;

  static getDerivedStateFromError(): RenderErrorBoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    this.headingRef.current?.focus({ preventScroll: true });
    if (this.reported) return;
    this.reported = true;
    // The app starts analytics in an effect, which never runs when the first render fails.
    initAnalytics();
    // The error name only: messages could carry game state.
    trackException(`render_${error instanceof Error ? error.name : "Error"}`, true);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const { editions = EDITIONS, onReload = reloadPage } = this.props;
    return <RenderErrorScreen headingRef={this.headingRef} saved={hasStoredSave(editions)} onReload={onReload} />;
  }
}
