// @vitest-environment jsdom
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_STORAGE_KEY } from "../../src/features/game/store/settings";
import { App } from "../../src/app/App";
import { getVisibleLineGroupIds, setVisibleLineGroupIds } from "../../src/features/map/lineVisibilityStore";
import { FIXTURE_EDITIONS, fixtureFileResponses } from "./fixtures/editions";
import { chooseSetting, chosenSetting, dispatchReactEvent, flushReact, followSwitchOn, mountReact } from "./helpers/reactDom";
import { seedFirstPlayGuide } from "./helpers/notices";

beforeEach(() => { localStorage.removeItem(SETTINGS_STORAGE_KEY); });

vi.mock("../../src/features/map/RailwayMap", () => ({
  RailwayMap: () => createElement("div", { "data-testid": "map" }),
}));

describe("edition app switching", () => {
  beforeEach(() => {
    localStorage.clear();
    seedFirstPlayGuide(localStorage);
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const version = url.startsWith("/fixture-b/") ? "fixture-data-b" : "fixture-data-a";
      const file = url.split("/").at(-1)!;
      const value = fixtureFileResponses(version)[file];
      return { ok: true, json: async () => value };
    }));
  });

  it("switches editions, uses their own save keys, and defaults after remount", async () => {
    const mounted = mountReact(createElement(App, { editions: FIXTURE_EDITIONS }));
    await flushReact();
    expect(mounted.container.textContent).toContain("Fixture A");
    const picker = mounted.container.querySelector("select")!;
    picker.value = "fixture-b";
    dispatchReactEvent(picker, new Event("change", { bubbles: true }));
    await flushReact();
    expect(mounted.container.textContent).toContain("Fixture B");
    expect(document.activeElement).toBe(mounted.container.querySelector("select"));
    expect(document.title).toBe("Fixture B");
    expect(localStorage.getItem(FIXTURE_EDITIONS[0].saveKey)).toBeNull();
    mounted.cleanup();

    const reloaded = mountReact(createElement(App, { editions: FIXTURE_EDITIONS }));
    await flushReact();
    expect(reloaded.container.textContent).toContain("Fixture A");
    reloaded.cleanup();
    vi.unstubAllGlobals();
  });

  it("keeps global speed, follow and presentation when an edition remounts GameApp", async () => {
    const mounted = mountReact(createElement(App, { editions: FIXTURE_EDITIONS }));
    const click = (label: string): void => {
      const button = [...mounted.container.querySelectorAll("button")].find((entry) => entry.textContent?.includes(label));
      if (!button) throw new Error(`Missing button: ${label}`);
      dispatchReactEvent(button, new MouseEvent("click", { bubbles: true }));
    };
    try {
      await flushReact();
      click("はじめから");
      click("メニュー");
      chooseSetting(mounted.container, "駒の速さ", "はやい");
      chooseSetting(mounted.container, "演出", "重要なときだけ");
      click("現在地を追う");
      expect(chosenSetting(mounted.container, "駒の速さ")).toBe("はやい");
      expect(chosenSetting(mounted.container, "演出")).toBe("重要なときだけ");
      expect(followSwitchOn(mounted.container)).toBe(false);
      click("タイトル");
      const picker = mounted.container.querySelector("select")!;
      picker.value = "fixture-b";
      dispatchReactEvent(picker, new Event("change", { bubbles: true }));
      await flushReact();
      click("はじめから");
      click("メニュー");
      expect(mounted.container.textContent).toContain("Fixture B");
      expect(chosenSetting(mounted.container, "駒の速さ")).toBe("はやい");
      expect(chosenSetting(mounted.container, "演出")).toBe("重要なときだけ");
      expect(followSwitchOn(mounted.container)).toBe(false);
      expect(JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY)!)).toEqual({
        version: 1, speedId: "fast", follow: false, presentationLevel: "important",
      });
    } finally {
      mounted.cleanup();
      vi.unstubAllGlobals();
    }
  });

  it("does not access storage when switching without starting", async () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    const mounted = mountReact(createElement(App, { editions: FIXTURE_EDITIONS }));
    await flushReact();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const removeItem = vi.spyOn(Storage.prototype, "removeItem");
    mounted.container.querySelector("select")!.value = "fixture-b";
    dispatchReactEvent(mounted.container.querySelector("select")!, new Event("change", { bubbles: true }));
    await flushReact();
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    mounted.cleanup();
    getItem.mockRestore();
    setItem.mockRestore();
    removeItem.mockRestore();
    vi.unstubAllGlobals();
  });

  it("writes a new game only into the selected edition slot and resets line visibility", async () => {
    setVisibleLineGroupIds(["old-selection"]);
    const mounted = mountReact(createElement(App, { editions: FIXTURE_EDITIONS }));
    await flushReact();
    const picker = mounted.container.querySelector("select")!;
    picker.value = "fixture-b";
    dispatchReactEvent(picker, new Event("change", { bubbles: true }));
    await flushReact();
    expect(getVisibleLineGroupIds()).toBeNull();
    const start = [...mounted.container.querySelectorAll("button")]
      .find((button) => button.textContent === "はじめから")!;
    expect(start.disabled).toBe(false);
    dispatchReactEvent(start, new MouseEvent("click", { bubbles: true }));
    await flushReact();
    expect(localStorage.getItem(FIXTURE_EDITIONS[0]!.saveKey)).toBeNull();
    expect(localStorage.getItem(FIXTURE_EDITIONS[1]!.saveKey)).not.toBeNull();
    mounted.cleanup();
    vi.unstubAllGlobals();
  });
});

// Mounted trees are cleaned up by their tests before clearing shared preferences.
afterEach(() => { localStorage.removeItem(SETTINGS_STORAGE_KEY); });
