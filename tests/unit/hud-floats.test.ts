// @vitest-environment jsdom
import { act, createElement, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HUD_FLOATS_LAYOUT_EVENT, HUD_FLOATS_SELECTOR, useHudFloatsLayoutEvent } from "../../src/features/game/hudFloats";
import { mountReact, type MountedReact } from "./helpers/reactDom";

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly observe = vi.fn((_target: Element): void => undefined);
  readonly disconnect = vi.fn((): void => undefined);

  constructor(private readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this);
  }

  trigger(): void {
    this.callback([], this as unknown as ResizeObserver);
  }
}

function Panel({ withFloats }: { withFloats: boolean }): React.JSX.Element {
  const panelRef = useRef<HTMLElement>(null);
  useHudFloatsLayoutEvent(panelRef);
  return createElement("main", { ref: panelRef }, withFloats && createElement("div", { className: HUD_FLOATS_SELECTOR.slice(1) }));
}

let mounted: MountedReact | null = null;
const onLayout = vi.fn();

beforeEach(() => {
  FakeResizeObserver.instances = [];
  onLayout.mockClear();
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  window.addEventListener(HUD_FLOATS_LAYOUT_EVENT, onLayout);
});

afterEach(() => {
  mounted?.cleanup();
  mounted = null;
  window.removeEventListener(HUD_FLOATS_LAYOUT_EVENT, onLayout);
  vi.unstubAllGlobals();
});

describe("useHudFloatsLayoutEvent", () => {
  it("reports every size change of the floats, and nothing before one", () => {
    mounted = mountReact(createElement(Panel, { withFloats: true }));
    const observer = FakeResizeObserver.instances[0]!;
    expect(observer.observe).toHaveBeenCalledExactlyOnceWith(mounted.container.querySelector(HUD_FLOATS_SELECTOR));
    expect(onLayout).not.toHaveBeenCalled();

    act(() => observer.trigger());
    act(() => observer.trigger());
    expect(onLayout).toHaveBeenCalledTimes(2);
  });

  it("keeps one observer across renders and disconnects it on unmount", () => {
    mounted = mountReact(createElement(Panel, { withFloats: true }));
    act(() => mounted!.root.render(createElement(Panel, { withFloats: true })));
    expect(FakeResizeObserver.instances).toHaveLength(1);

    mounted.cleanup();
    mounted = null;
    expect(FakeResizeObserver.instances[0]!.disconnect).toHaveBeenCalledOnce();
  });

  it("does nothing without the floats or without ResizeObserver", () => {
    mounted = mountReact(createElement(Panel, { withFloats: false }));
    expect(FakeResizeObserver.instances).toHaveLength(0);
    mounted.cleanup();

    vi.stubGlobal("ResizeObserver", undefined);
    mounted = mountReact(createElement(Panel, { withFloats: true }));
    expect(onLayout).not.toHaveBeenCalled();
  });
});
