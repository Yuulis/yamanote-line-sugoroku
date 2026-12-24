// @vitest-environment jsdom
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RenderErrorBoundary } from "../../src/app/RenderErrorBoundary";
import { ISSUES_URL, X_ACCOUNT_URL } from "../../src/features/game/contactLinks";
import { FIXTURE_EDITIONS } from "./fixtures/editions";
import { dispatchReactEvent, mountReact, type MountedReact } from "./helpers/reactDom";

const { initAnalytics, trackException } = vi.hoisted(() => ({ initAnalytics: vi.fn(), trackException: vi.fn() }));
vi.mock("../../src/features/analytics/analytics", () => ({ initAnalytics, trackException }));

const SECRET = "seed=abc123";

function Broken({ fail }: { fail: boolean }): React.JSX.Element {
  if (fail) throw new TypeError(SECRET);
  return createElement("p", null, "ゲーム");
}

describe("render error boundary", () => {
  let mounted: MountedReact | null = null;
  const onReload = vi.fn();

  function mount(fail = true): MountedReact {
    mounted = mountReact(createElement(RenderErrorBoundary, {
      editions: FIXTURE_EDITIONS,
      onReload,
      children: createElement(Broken, { fail }),
    }));
    return mounted;
  }

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    // React logs every caught render error.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    mounted?.cleanup();
    mounted = null;
    vi.restoreAllMocks();
  });

  it("renders the app untouched while nothing fails", () => {
    const { container } = mount(false);
    expect(container.textContent).toBe("ゲーム");
    expect(trackException).not.toHaveBeenCalled();
  });

  it("replaces a failed app with a focused message, a reload button and contact links", () => {
    const { container } = mount();
    expect(document.activeElement).toBe(container.querySelector("h1"));
    expect(container.querySelector("h1")!.textContent).toBe("画面を表示できませんでした");
    expect([...container.querySelectorAll("a")].map((link) => link.href)).toEqual([ISSUES_URL, X_ACCOUNT_URL]);
    dispatchReactEvent(container.querySelector("button")!, new MouseEvent("click", { bubbles: true }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("promises the resume only when some edition has a stored save", () => {
    const first = mount();
    expect(first.container.textContent).not.toContain("つづきから");
    first.cleanup();
    localStorage.setItem(FIXTURE_EDITIONS[1]!.saveKey, "{}");
    expect(mount().container.textContent).toContain("つづきから");
  });

  it("still shows the message when storage cannot be read", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(mount().container.textContent).toContain("再読み込みすると、タイトル画面に戻ります。");
  });

  it("reports the error once, by name only", () => {
    mount();
    expect(initAnalytics).toHaveBeenCalledTimes(1);
    expect(trackException.mock.calls).toEqual([["render_TypeError", true]]);
  });
});
