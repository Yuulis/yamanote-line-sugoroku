// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { StrictMode, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameApp } from "../../src/app/GameApp";
import { loadRailwayData } from "../../src/data/loaders";
import { EDITIONS, saveKeyForEdition } from "../../src/features/editions/registry";
import type { EditionRegistry } from "../../src/features/editions/types";
import { createItemGame, serializeGame } from "../../src/features/game/engine";
import { FIRST_PLAY_HINT_IDS, type GuideCandidate } from "../../src/features/game/firstPlayGuide";
import { networkFromData } from "../../src/features/game/networkFromData";
import * as turnMomentPresentation from "../../src/features/game/turnMomentPresentation";
import {
  GUIDE_STARTED_KEY,
  guideHintStorageKey,
} from "../../src/features/game/store/guide";
import { FIRST_TURN_NOTICE_KEY } from "../../src/features/game/store/notices";
import type { StorageLike } from "../../src/features/game/store/persistence";
import * as motionPreference from "../../src/features/game/usePrefersReducedMotion";
import { seedFirstPlayGuide } from "./helpers/notices";
import { dispatchReactEvent, mountReact, type MountedReact } from "./helpers/reactDom";

const { guideSnapshots } = vi.hoisted(() => ({
  guideSnapshots: [] as Array<{
    sessionId: number | null;
    candidateKeys: readonly string[];
    obscured: boolean;
    showClear: boolean;
  }>,
}));

vi.mock("../../src/features/game/useFirstPlayGuide", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/features/game/useFirstPlayGuide")>();
  return {
    ...actual,
    useFirstPlayGuide: (options: Parameters<typeof actual.useFirstPlayGuide>[0]) => {
      guideSnapshots.push({
        sessionId: options.sessionId,
        candidateKeys: options.candidates.map((candidate) => candidate.key),
        obscured: options.obscured,
        showClear: options.showClear,
      });
      return actual.useFirstPlayGuide(options);
    },
  };
});

vi.mock("../../src/features/map/RailwayMap", () => ({ RailwayMap: () => createElement("div") }));

const data = await loadRailwayData("", async (file) =>
  JSON.parse(readFileSync(`tests/e2e/fixtures/data/${file}`, "utf8")));
const result = networkFromData(data);
if (!result.ok) throw new Error(result.reason);
const network = result.network;
const edition = EDITIONS[0];
let mounted: MountedReact | null = null;
const showModalDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
const closeDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
const scrollIntoViewDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");

function appNode(editions: EditionRegistry = EDITIONS): React.JSX.Element {
  return createElement(GameApp, {
    data,
    network,
    edition,
    picker: {
      editions,
      editionId: edition.id,
      onEditionChange: vi.fn(),
      focusPicker: false,
      onPickerFocusRestored: vi.fn(),
    },
  });
}

function mountApp(strict = false, editions: EditionRegistry = EDITIONS): void {
  const child = appNode(editions);
  mounted = mountReact(strict ? createElement(StrictMode, null, child) : child);
}

function button(label: string): HTMLButtonElement {
  const found = [...mounted!.container.querySelectorAll("button")]
    .find((candidate) => `${candidate.getAttribute("aria-label") ?? ""} ${candidate.textContent ?? ""}`.includes(label));
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}

function click(label: string): void {
  dispatchReactEvent(button(label), new MouseEvent("click", { bubbles: true }));
}

function lastGuideSnapshot(): { sessionId: number | null } {
  const snapshot = guideSnapshots.at(-1);
  if (!snapshot) throw new Error("Expected useFirstPlayGuide to run");
  return { sessionId: snapshot.sessionId };
}

function lastGuideOptions() {
  const snapshot = guideSnapshots.at(-1);
  if (!snapshot) throw new Error("Expected useFirstPlayGuide to run");
  return snapshot;
}

function createMemoryStorage(): StorageLike & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
  };
}

beforeEach(() => {
  localStorage.clear();
  guideSnapshots.length = 0;
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement): void { this.setAttribute("open", ""); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value(this: HTMLDialogElement): void { this.removeAttribute("open"); },
  });
  Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
});

afterEach(() => {
  mounted?.cleanup();
  mounted = null;
  vi.restoreAllMocks();
  if (showModalDescriptor) Object.defineProperty(HTMLDialogElement.prototype, "showModal", showModalDescriptor);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  if (closeDescriptor) Object.defineProperty(HTMLDialogElement.prototype, "close", closeDescriptor);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  if (scrollIntoViewDescriptor) Object.defineProperty(Element.prototype, "scrollIntoView", scrollIntoViewDescriptor);
  else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  localStorage.clear();
});

describe("GameApp first-play eligibility", () => {
  it("blocks a hint on the first render that publishes its pickup toast", () => {
    const candidate: GuideCandidate = {
      key: "1:1:item",
      sessionId: 1,
      turn: 1,
      copy: {
        copyId: "item",
        hintId: "item",
        sectionId: "items",
        text: "アイテムを手に入れました。持ち物を押すと、効果と使うタイミングが分かります。",
      },
    };
    const toastText = "出目調整券±1を手に入れた！";
    const derive = turnMomentPresentation.deriveTurnMomentDisplay;
    vi.spyOn(motionPreference, "usePrefersReducedMotion").mockReturnValue(true);
    vi.spyOn(turnMomentPresentation, "deriveTurnMomentDisplay").mockImplementation((input) => {
      const display = derive(input);
      if (display?.phase !== "published" || display.turn !== 1) return display;
      return {
        ...display,
        guideCandidates: [candidate],
        toastInputs: [{
          key: "1:1:0", sessionId: 1, turn: 1, eventIndex: 0, text: toastText, tone: "good", sticky: false,
        }],
      };
    });
    mountApp();
    click("はじめから");
    click("サイコロを振る");

    const published = guideSnapshots.filter(({ candidateKeys }) => candidateKeys.includes(candidate.key));
    expect(published.length).toBeGreaterThan(0);
    expect(published.filter(({ obscured }) => !obscured)).toEqual([]);
    expect(mounted!.container.querySelector(".toast-host")?.textContent).toContain(toastText);
    expect(mounted!.container.querySelector(".first-play-hint")).toBeNull();
    expect(mounted!.container.querySelector('[role="status"]')?.textContent).not.toContain(candidate.copy.text);
    expect(localStorage.getItem(guideHintStorageKey("item"))).toBeNull();
  });

  it("routes an eligible published candidate through the card and restores its 詳しく focus after rules", async () => {
    const candidate: GuideCandidate = {
      key: "1:1:lottery",
      sessionId: 1,
      turn: 1,
      copy: {
        copyId: "lottery-service",
        hintId: "lottery",
        sectionId: "lottery",
        text: "乗換駅で止まると、次に乗る路線を抽選します。",
      },
    };
    const derive = turnMomentPresentation.deriveTurnMomentDisplay;
    vi.spyOn(turnMomentPresentation, "deriveTurnMomentDisplay").mockImplementation((input) => {
      const display = derive(input);
      return display ? { ...display, guideCandidates: [candidate] } : display;
    });
    mountApp();

    click("はじめから");

    expect(lastGuideOptions()).toMatchObject({
      sessionId: 1,
      candidateKeys: [candidate.key],
      showClear: false,
    });
    await new Promise<void>((resolve) => queueMicrotask(resolve));

    const card = mounted!.container.querySelector<HTMLElement>(".first-play-hint");
    expect(card?.textContent).toContain(candidate.copy.text);
    expect(card?.closest(".game-panel")).toBeNull();
    expect(card?.closest(".toast-host")).toBeNull();
    expect(lastGuideOptions().obscured).toBe(false);
    expect(localStorage.getItem(guideHintStorageKey("lottery"))).toBe("1");
    const writesBeforeRules = vi.spyOn(Storage.prototype, "setItem");
    const details = card?.querySelector<HTMLButtonElement>("[data-guide-action=details]");
    if (!details) throw new Error("Expected the 詳しく action on the hint card");
    dispatchReactEvent(details, new MouseEvent("click", { bubbles: true }));

    const rules = mounted!.container.querySelector<HTMLDialogElement>(".rules-dialog");
    expect(rules?.open).toBe(true);
    expect(rules?.querySelector('.rules-guide__section[id$="-lottery"]')).not.toBeNull();
    expect(mounted!.container.querySelector(".first-play-hint")).toBeNull();
    dispatchReactEvent(rules!.querySelector<HTMLButtonElement>(".rules-dialog__close")!, new MouseEvent("click", { bubbles: true }));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    const restoredCard = mounted!.container.querySelector<HTMLElement>(".first-play-hint");
    expect(restoredCard?.getAttribute("data-guide-candidate-key")).toBe(candidate.key);
    expect(document.activeElement).toBe(restoredCard?.querySelector("[data-guide-action=details]"));
    expect(localStorage.getItem(guideHintStorageKey("lottery"))).toBe("1");
    expect(writesBeforeRules.mock.calls.filter(([key]) => key === guideHintStorageKey("lottery"))).toHaveLength(0);
    expect(mounted!.container.querySelector('[role="status"]')?.textContent).not.toBe(candidate.copy.text);
  });

  it("does not display forwarded candidates to an existing player", () => {
    const candidate: GuideCandidate = {
      key: "1:1:lottery",
      sessionId: 1,
      turn: 1,
      copy: { copyId: "lottery-service", hintId: "lottery", sectionId: "lottery", text: "抽選の説明" },
    };
    const derive = turnMomentPresentation.deriveTurnMomentDisplay;
    vi.spyOn(turnMomentPresentation, "deriveTurnMomentDisplay").mockImplementation((input) => {
      const display = derive(input);
      return display ? { ...display, guideCandidates: [candidate] } : display;
    });
    localStorage.setItem(GUIDE_STARTED_KEY, "1");
    mountApp();

    click("はじめから");

    expect(lastGuideOptions().candidateKeys).toContain(candidate.key);
    expect(lastGuideOptions().sessionId).toBeNull();
    expect(mounted!.container.querySelector(".first-play-hint")).toBeNull();
    expect(localStorage.getItem(guideHintStorageKey("lottery"))).toBeNull();
  });

  it("fixes eligibility before the turn-zero save and binds it to that new session", () => {
    const writeOrder: string[] = [];
    let startedReads = 0;
    const setItem = Storage.prototype.setItem;
    const getItem = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key) {
      if (key === GUIDE_STARTED_KEY) startedReads += 1;
      return getItem.call(this, key);
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      writeOrder.push(key);
      setItem.call(this, key, value);
    });
    mountApp(true);

    click("はじめから");

    expect(startedReads).toBe(1);
    expect(localStorage.getItem(GUIDE_STARTED_KEY)).toBe("1");
    expect(writeOrder.indexOf(GUIDE_STARTED_KEY)).toBeGreaterThanOrEqual(0);
    expect(writeOrder.indexOf(GUIDE_STARTED_KEY)).toBeLessThan(writeOrder.indexOf(edition.saveKey));
    expect(lastGuideSnapshot()).toEqual({ sessionId: 1 });
    expect(localStorage.getItem(edition.saveKey)).not.toBeNull();
    expect(JSON.parse(localStorage.getItem(edition.saveKey)!).turn).toBe(0);
    expect(mounted!.container.querySelector(".first-play-hint")).not.toBeNull();

    localStorage.setItem(FIRST_TURN_NOTICE_KEY, "1");
    click("メニュー");
    expect(lastGuideSnapshot()).toEqual({ sessionId: 1 });
    expect(startedReads).toBe(2);
    expect(writeOrder.filter((key) => key === GUIDE_STARTED_KEY)).toHaveLength(1);
  });

  it("remembers an existing save observation after the player deletes it", () => {
    localStorage.setItem(edition.saveKey, serializeGame(createItemGame(edition.config, "existing-save", network)));
    mountApp();

    click("セーブを削除");
    click("削除する");
    expect(localStorage.getItem(edition.saveKey)).toBeNull();
    click("はじめから");

    expect(localStorage.getItem(GUIDE_STARTED_KEY)).toBeNull();
    expect(lastGuideSnapshot()).toEqual({ sessionId: null });
  });

  it("remembers a successful turn-zero save after the save is deleted in the same mount", () => {
    const getItem = Storage.prototype.getItem;
    let startedReadCount = 0;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key) {
      if (key === GUIDE_STARTED_KEY) {
        startedReadCount += 1;
        if (startedReadCount === 1) throw new Error("temporarily blocked");
      }
      return getItem.call(this, key);
    });
    mountApp();

    click("はじめから");

    expect(startedReadCount).toBe(1);
    expect(lastGuideSnapshot()).toEqual({ sessionId: null });
    expect(JSON.parse(localStorage.getItem(edition.saveKey)!).turn).toBe(0);

    localStorage.removeItem(edition.saveKey);
    click("メニュー");
    click("タイトルに戻る");
    expect(localStorage.getItem(edition.saveKey)).toBeNull();
    click("はじめから");

    expect(startedReadCount).toBe(2);
    expect(lastGuideSnapshot()).toEqual({ sessionId: null });
  });

  it("checks saves for every known edition before allowing the guide", () => {
    const otherEdition = { ...edition, id: "other-edition", saveKey: saveKeyForEdition("other-edition") };
    const editions = [edition, otherEdition] as const satisfies EditionRegistry;
    localStorage.setItem(otherEdition.saveKey, serializeGame(createItemGame(edition.config, "other-save", network)));
    mountApp(false, editions);

    click("はじめから");

    expect(localStorage.getItem(GUIDE_STARTED_KEY)).toBeNull();
    expect(lastGuideSnapshot()).toEqual({ sessionId: null });
  });

  it("never marks a resumed turn-zero session as first play", () => {
    localStorage.setItem(edition.saveKey, serializeGame(createItemGame(edition.config, "resume-turn-zero", network)));
    mountApp();

    click("つづきから");

    expect(localStorage.getItem(GUIDE_STARTED_KEY)).toBeNull();
    expect(lastGuideSnapshot()).toEqual({ sessionId: null });
  });

  it("treats an invalid save payload as an existing save", () => {
    localStorage.setItem(edition.saveKey, "not a valid game save");
    mountApp();

    click("はじめから");

    expect(localStorage.getItem(GUIDE_STARTED_KEY)).toBeNull();
    expect(lastGuideSnapshot()).toEqual({ sessionId: null });
  });

  it("keeps the in-memory started decision after every storage write fails", () => {
    const attemptedWrites: string[] = [];
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key) {
      attemptedWrites.push(key);
      throw new Error("quota");
    });
    mountApp();

    click("はじめから");
    expect(lastGuideSnapshot()).toEqual({ sessionId: 1 });
    click("メニュー");
    click("タイトルに戻る");
    click("はじめから");

    expect(attemptedWrites.filter((key) => key === GUIDE_STARTED_KEY)).toHaveLength(1);
    expect(lastGuideSnapshot()).toEqual({ sessionId: null });
  });

  it("suppresses eligibility when the #68 flag is set", () => {
    seedFlag(FIRST_TURN_NOTICE_KEY);
    mountApp();
    click("はじめから");
    expect(localStorage.getItem(GUIDE_STARTED_KEY)).toBeNull();
    expect(lastGuideSnapshot().sessionId).toBeNull();
  });

  it("suppresses eligibility when only the save key is unreadable", () => {
    const getItem = Storage.prototype.getItem;
    const readKeys: string[] = [];
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key) {
      readKeys.push(key);
      if (key === edition.saveKey) throw new Error("save key blocked");
      return getItem.call(this, key);
    });
    mountApp();

    click("はじめから");

    expect(readKeys).toContain(FIRST_TURN_NOTICE_KEY);
    expect(readKeys).toContain(GUIDE_STARTED_KEY);
    expect(localStorage.getItem(FIRST_TURN_NOTICE_KEY)).toBeNull();
    expect(localStorage.getItem(GUIDE_STARTED_KEY)).toBeNull();
    expect(lastGuideSnapshot().sessionId).toBeNull();
  });
});

describe("first-play unit seed helper", () => {
  it("seeds guide state independently from the #68 notice key", () => {
    const store = createMemoryStorage();

    seedFirstPlayGuide(store);

    expect(store.getItem(GUIDE_STARTED_KEY)).toBe("1");
    for (const hintId of FIRST_PLAY_HINT_IDS) {
      expect(store.getItem(guideHintStorageKey(hintId))).toBe("1");
    }
    expect(store.getItem(FIRST_TURN_NOTICE_KEY)).toBeNull();
  });
});

function seedFlag(key: string): void {
  localStorage.setItem(key, "1");
}
