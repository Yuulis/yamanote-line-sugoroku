// @vitest-environment jsdom
import { act, createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RulesGuide, focusRulesSection, type RulesGuideProps } from "../../src/features/game/components/RulesGuide";
import { TitleScreen } from "../../src/features/game/components/TitleScreen";
import { EDITIONS } from "../../src/features/editions/registry";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { ITEM_DESCRIPTIONS, ITEM_TONE_TEXT, itemTone } from "../../src/features/game/itemPresentation";
import { buildRulesGuide, type RulesSectionId } from "../../src/features/game/rulesGuide";
import type { ItemKind } from "../../src/types/network";
import { dispatchReactEvent, mountReact, type MountedReact } from "./helpers/reactDom";

const ID_PREFIX = "test-rules";
const SECTION_IDS: readonly RulesSectionId[] = ["goal", "lottery", "items", "controls", "save"];
const AUTO_TRIGGER_WORDING = "自動で発動";
const PHONE_REDUCED_SELECTOR = ".rules-guide__phone-reduced";

const model = buildRulesGuide(ITEM_GAME_CONFIG);
let mounted: MountedReact | null = null;
let scrollStubbed = false;

function mountGuide(overrides: Partial<RulesGuideProps> = {}): HTMLElement {
  mounted = mountReact(createElement(RulesGuide, { model, idPrefix: ID_PREFIX, ...overrides }));
  return mounted.container;
}

afterEach(() => {
  mounted?.cleanup();
  mounted = null;
  // jsdom does not implement scrollIntoView; remove the stub so other cases see the environment default.
  if (scrollStubbed) Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  scrollStubbed = false;
});

describe("RulesGuide", () => {
  it("renders all five labelled sections with prefixed ids", () => {
    const container = mountGuide();

    const sections = [...container.querySelectorAll<HTMLElement>("section.rules-guide__section")];
    expect(sections.map((section) => section.id)).toEqual(SECTION_IDS.map((id) => `${ID_PREFIX}-${id}`));
    sections.forEach((section, index) => {
      const heading = container.querySelector<HTMLElement>(`#${section.getAttribute("aria-labelledby")}`);
      expect(heading?.tagName).toBe("H2");
      expect(heading?.getAttribute("tabindex")).toBe("-1");
      expect(heading?.textContent).toBe(model.sections[index]!.heading);
    });
  });

  it("renders configured item icons names and effects", () => {
    const container = mountGuide();

    const rows = [...container.querySelectorAll<HTMLElement>(".rules-guide__item")];
    expect(rows.map((row) => row.dataset.itemKind)).toEqual(model.items.map((item) => item.kind));
    rows.forEach((row, index) => {
      const item = model.items[index]!;
      expect(row.querySelector("svg.item-icon")).not.toBeNull();
      expect(row.querySelector(".rules-guide__item-name")?.textContent).toBe(item.name);
      expect(row.querySelector(".rules-guide__item-effect")?.textContent).toBe(item.effect);
      expect(row.querySelector(".rules-guide__item-timing")?.textContent).toBe(item.timing);
      // The tone is a fill for sighted players and words for assistive technology only.
      expect(row.classList.contains(`rules-guide__item--${itemTone(item.kind)}`)).toBe(true);
      expect(row.querySelector(".visually-hidden")?.textContent).toBe(ITEM_TONE_TEXT[itemTone(item.kind)]);
    });
    expect(container.querySelector(`#${ID_PREFIX}-items`)?.textContent).toContain(ITEM_DESCRIPTIONS.double.name);
  });

  it("navigation focuses the requested section", () => {
    const container = mountGuide();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    scrollStubbed = true;

    const buttons = [...container.querySelectorAll<HTMLButtonElement>(".rules-guide__nav button")];
    expect(buttons.map((button) => button.textContent)).toEqual(model.sections.map((section) => section.heading));
    dispatchReactEvent(buttons[2]!, new MouseEvent("click", { bubbles: true }));

    expect(document.activeElement).toBe(container.querySelector(`#${ID_PREFIX}-items h2`));
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  });

  it("groups the items by tone under named lists", () => {
    const container = mountGuide();

    const lists = [...container.querySelectorAll<HTMLElement>(".rules-guide__items")];
    const names = lists.map((list) => container.querySelector(`#${list.getAttribute("aria-labelledby")}`)?.textContent);
    expect(names).toEqual(["持ち物に入り、選んで使う", "拾うと自動で発動"]);
    const tones = lists.map((list) => new Set([...list.children].map((row) => itemTone((row as HTMLElement).dataset.itemKind as ItemKind))));
    expect(tones).toEqual([new Set(["good"]), new Set(["bad"])]);
  });

  it("marks one section as current and follows the focused heading", () => {
    const container = mountGuide();
    const current = () => [...container.querySelectorAll('.rules-guide__nav [aria-current="true"]')].map((button) => button.textContent);
    expect(current()).toEqual(["ゲームの流れ"]);

    Element.prototype.scrollIntoView = vi.fn();
    scrollStubbed = true;
    act(() => { focusRulesSection(container, ID_PREFIX, "save"); });

    expect(current()).toEqual(["セーブ"]);
  });

  it("keeps a section reached by focus current until the player scrolls on", () => {
    const container = mountGuide();
    const scroller = container.querySelector(".rules-guide")!.parentElement!;
    const scrollTo = (top: number) => {
      scroller.scrollTop = top;
      act(() => { scroller.dispatchEvent(new Event("scroll")); });
    };
    const current = () => container.querySelector('.rules-guide__nav [aria-current="true"]')?.textContent;
    Element.prototype.scrollIntoView = vi.fn();
    scrollStubbed = true;
    act(() => { focusRulesSection(container, ID_PREFIX, "controls"); });

    // jsdom has no layout, so every position counts as the end of the content: the last section.
    scrollTo(500);
    expect(current()).toBe("操作と設定");
    scrollTo(510);
    expect(current()).toBe("セーブ");
  });

  it("lists the summary in order and keeps the details folded until asked", () => {
    const container = mountGuide();
    const goal = model.sections[0]!;

    const summary = container.querySelector(`#${ID_PREFIX}-goal ol.rules-guide__summary`);
    expect([...summary!.children].map((line) => line.textContent)).toEqual(goal.paragraphs);
    const folded = [...container.querySelectorAll<HTMLDetailsElement>("details.rules-guide__details")];
    expect(folded.map((details) => details.querySelector("summary")?.textContent))
      .toEqual(model.sections.flatMap((section) => section.details ? [section.details.label] : []));
    expect(folded.every((details) => !details.open)).toBe(true);
  });

  it("unfolds only the section a player asked to know more about", () => {
    const container = mountGuide();
    Element.prototype.scrollIntoView = vi.fn();
    scrollStubbed = true;
    const openSections = () => [...container.querySelectorAll("details[open]")].map((details) => details.closest("section")?.id);

    act(() => { focusRulesSection(container, ID_PREFIX, "items"); });
    expect(openSections()).toEqual([]);
    act(() => { focusRulesSection(container, ID_PREFIX, "lottery", true); });
    expect(openSections()).toEqual([`${ID_PREFIX}-lottery`]);
  });

  it("keeps shortcut content semantically separate", () => {
    const container = mountGuide();

    const shortcuts = container.querySelector<HTMLElement>(".rules-guide__shortcuts");
    expect(shortcuts).not.toBeNull();
    expect(shortcuts?.closest("section.rules-guide__section")).toBeNull();
    expect(shortcuts?.tagName).toBe("ASIDE");
    expect(shortcuts?.getAttribute("aria-labelledby")).toBe(shortcuts?.querySelector("h2")?.id);
    expect([...shortcuts!.querySelectorAll("li")].map((entry) => entry.textContent)).toEqual(model.shortcuts);
    for (const section of container.querySelectorAll("section.rules-guide__section")) {
      expect(model.shortcuts.some((line) => section.textContent?.includes(line))).toBe(false);
    }
    expect(container.querySelectorAll(".rules-guide__nav button")).toHaveLength(SECTION_IDS.length);
  });

  it("marks only duplicate detail for phone reduction", () => {
    const container = mountGuide();

    const reduced = [...container.querySelectorAll<HTMLElement>(PHONE_REDUCED_SELECTOR)];
    const rows = [...container.querySelectorAll<HTMLElement>(".rules-guide__item")];
    const harmful = rows.filter((row) => row.classList.contains("rules-guide__item--bad"));
    const beneficial = rows.filter((row) => row.classList.contains("rules-guide__item--good"));
    const harmfulTimings = harmful.map((row) => row.querySelector(".rules-guide__item-timing"));
    const itemsText = model.sections.find((section) => section.id === "items")!.paragraphs.join("");
    expect(harmful.length).toBeGreaterThan(0);
    expect(beneficial.length).toBeGreaterThan(0);
    expect(reduced).toHaveLength(1 + harmful.length);
    expect(reduced).toEqual(expect.arrayContaining([container.querySelector(".rules-guide__nav"), ...harmfulTimings]));
    for (const timing of harmfulTimings) {
      expect(timing?.textContent).toContain(AUTO_TRIGGER_WORDING);
    }
    expect(itemsText).toContain("不利なアイテムは持ち物に入らず、自動で発動します。");
    for (const row of beneficial) {
      expect(row.querySelector(".rules-guide__item-timing")?.matches(PHONE_REDUCED_SELECTOR)).toBe(false);
    }
    for (const element of reduced) {
      expect(element.querySelector("svg, h2, .rules-guide__item-name, .rules-guide__item-effect, p")).toBeNull();
    }
  });

  it("focusRulesSection focuses the heading and reports a missing section", () => {
    const container = mountGuide();
    Element.prototype.scrollIntoView = vi.fn();
    scrollStubbed = true;

    expect(focusRulesSection(container, ID_PREFIX, "save")).toBe(true);
    expect(document.activeElement).toBe(container.querySelector(`#${ID_PREFIX}-save h2`));
    expect(focusRulesSection(container, "other-prefix", "save")).toBe(false);
  });
});

const RULES_BUTTON_NAME = "遊び方";
const BACK_BUTTON_NAME = "タイトルへ戻る";
const CREDITS_BUTTON_NAME = "クレジット";
const TITLE_RULES_ID_PREFIX = "title-rules";

function titleWithRules(rulesModel?: typeof model): MountedReact {
  return mountReact(createElement(TitleScreen, {
    manifest: null,
    network: null,
    display: EDITIONS[0]!.display,
    rulesModel,
    saveLookup: null,
    unavailableReason: null,
    notice: null,
    onNewGame: vi.fn(),
    onResume: vi.fn(),
    onDeleteSave: vi.fn(),
  }));
}

function buttonNamed(container: HTMLElement, name: string): HTMLButtonElement {
  return [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === name)!;
}

function clickButton(container: HTMLElement, name: string): void {
  dispatchReactEvent(buttonNamed(container, name), new MouseEvent("click", { bubbles: true }));
}

describe("TitleScreen rules sub-screen", () => {
  it("title rules screen changes main naming and restores focus", () => {
    Element.prototype.scrollIntoView = vi.fn();
    scrollStubbed = true;
    mounted = titleWithRules(model);
    const { container } = mounted;

    clickButton(container, RULES_BUTTON_NAME);

    const heading = container.querySelector("h1#rules-title");
    expect(heading?.textContent).toBe(RULES_BUTTON_NAME);
    expect(document.activeElement).toBe(heading);
    expect(container.querySelector("main")?.getAttribute("aria-labelledby")).toBe("rules-title");
    expect(container.querySelector("#game-title")).toBeNull();
    const sections = [...container.querySelectorAll("section.rules-guide__section")];
    expect(sections.map((section) => section.id)).toEqual(SECTION_IDS.map((id) => `${TITLE_RULES_ID_PREFIX}-${id}`));
    expect(container.querySelector(".title-screen__rules-body .rules-guide")).not.toBeNull();

    clickButton(container, BACK_BUTTON_NAME);

    expect(container.querySelector("main")?.getAttribute("aria-labelledby")).toBe("game-title");
    // The title view remounts, so the opener is looked up again after returning.
    expect(document.activeElement).toBe(buttonNamed(container, RULES_BUTTON_NAME));
  });

  it("Escape returns from rules without opening credits", () => {
    mounted = titleWithRules(model);
    const { container } = mounted;
    clickButton(container, RULES_BUTTON_NAME);

    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

    expect(container.querySelector("#rules-title")).toBeNull();
    expect(container.querySelector("#credits-title")).toBeNull();
    expect(container.querySelector("main")?.getAttribute("aria-labelledby")).toBe("game-title");
    expect(document.activeElement).toBe(buttonNamed(container, RULES_BUTTON_NAME));
    expect(document.activeElement).not.toBe(buttonNamed(container, CREDITS_BUTTON_NAME));
  });

  it("title without network renders rules without a target count", () => {
    mounted = titleWithRules(buildRulesGuide(EDITIONS[0]!.config));
    const { container } = mounted;

    clickButton(container, RULES_BUTTON_NAME);

    const goal = container.querySelector(`#${TITLE_RULES_ID_PREFIX}-goal`)?.textContent ?? "";
    expect(goal).toContain("すべての区間");
    expect(goal).not.toMatch(/全\d+区間/);
    expect(container.querySelectorAll("section.rules-guide__section")).toHaveLength(SECTION_IDS.length);
  });

  it("omits the rules button when no rules model is supplied", () => {
    mounted = titleWithRules(undefined);

    expect(buttonNamed(mounted.container, RULES_BUTTON_NAME)).toBeUndefined();
    expect(buttonNamed(mounted.container, CREDITS_BUTTON_NAME)).toBeDefined();
  });
});
