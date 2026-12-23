// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DiscardChoice } from "../../src/features/game/components/DiscardChoice";
import { EffectChips } from "../../src/features/game/components/EffectChips";
import { InventoryPanel } from "../../src/features/game/components/InventoryPanel";
import { GamePanel, type GamePanelProps } from "../../src/features/game/components/GamePanel";
import { ITEM_DESCRIPTIONS, ITEM_SHORT_NAMES, itemTiming } from "../../src/features/game/itemPresentation";
import { ItemUseDialog } from "../../src/features/game/components/ItemUseDialog";
import { RollAdjustment } from "../../src/features/game/components/RollAdjustment";
import { buildRailwayNetwork, createItemGame, platformPosition, targetSegmentIds } from "../../src/features/game/engine";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import type { ItemSessionView } from "../../src/features/game/itemSession";
import type { EffectChipModel } from "../../src/features/game/hudPresentation";
import type { ItemKind } from "../../src/types/network";
import { createItemSession, itemSessionView } from "../../src/features/game/itemSession";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import { deriveTurnMomentDisplay } from "../../src/features/game/turnMomentPresentation";
import { M_LINE, multiConfig, multiServiceInput } from "./fixtures/multiService";
import { dispatchReactEvent, mountReact, type MountedReact } from "./helpers/reactDom";

const mounted: MountedReact[] = [];
beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "show", {
    configurable: true,
    value(this: HTMLDialogElement) { this.setAttribute("open", ""); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) { this.setAttribute("open", ""); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value(this: HTMLDialogElement) { this.removeAttribute("open"); },
  });
});
afterEach(() => mounted.splice(0).forEach((mount) => mount.cleanup()));

function itemView(overrides: Partial<ItemSessionView> = {}): ItemSessionView {
  return {
    phase: "idle",
    identity: { sessionId: 1, turn: 0, decisionRevision: 0 },
    inventory: [
      { id: "route-1", kind: "route-ticket" },
      { id: "adjust-1", kind: "roll-adjust" },
      { id: "certificate-1", kind: "delay-certificate" },
    ],
    position: { currentStationId: "station-a", currentServiceId: "line-a", direction: 1 },
    draft: { items: [{ kind: "route-ticket", instanceId: "route-1", serviceId: "line-b" }] },
    usableItems: [
      { instanceId: "route-1", kind: "route-ticket", usable: true, reason: null, selected: true, recommended: true },
      { instanceId: "adjust-1", kind: "roll-adjust", usable: false, reason: "forced-turn", selected: false, recommended: true },
      { instanceId: "certificate-1", kind: "delay-certificate", usable: false, reason: "passive", selected: false, recommended: true },
    ],
    hints: {
      routes: [],
      direction: { directions: [], closerDirection: null },
      rapidHeadsTowardYamanote: false,
      deadheadDestination: { fromStationId: "station-a", toStationId: "station-y", serviceId: "yamanote", direction: 1, distance: 2 },
      deadheadRecommended: true,
      suspensionIgnored: false,
      suspendedServiceIds: [],
    },
    decision: null,
    effects: { delayDueTurns: [], suspensions: [], detourPending: false, oversleepPending: false },
    events: [],
    ...overrides,
  } as ItemSessionView;
}

function displayFor(session: GamePanelProps["session"], network: GamePanelProps["network"], stationId = session.game.currentStationId,
  completedSegmentIds = session.game.completedSegmentIds, view: ItemSessionView | null = itemSessionView(session, network), restoredOrOmitted = true): NonNullable<GamePanelProps["turnDisplay"]> {
  return deriveTurnMomentDisplay({
    session, network, presentation: createPresentationResolver(network),
    progress: { stationId, position: platformPosition(network, session.game.currentServiceId, stationId), completedSegmentIds, stepsCompleted: 0 },
    attempt: null, revealStage: "done", restoredOrOmitted, itemView: view,
  });
}

function routeDialogFixture(kind: "route-ticket" | "direction-ticket") {
  const network = buildRailwayNetwork(multiServiceInput());
  const config = { ...multiConfig(), itemPolicy: ITEM_GAME_CONFIG.itemPolicy };
  const game = createItemGame(config, "item-controls", network);
  const restored = {
    ...game,
    currentStationId: "b",
    currentServiceId: M_LINE,
    direction: 1 as const,
    inventory: [{ id: "choice-1", kind }],
  };
  const session = createItemSession(config, "item-controls", network, 1, restored);
  return {
    network,
    session,
    view: itemSessionView(session, network)!,
    presentation: createPresentationResolver(network),
  };
}

interface InventoryHarnessProps {
  view: ItemSessionView;
  onSelect: (instanceId: string, kind: ItemKind) => void;
}

/** Stable component identity: updates go through `mount.root.render(createElement(InventoryHarness, props))`. */
function InventoryHarness({ view, onSelect }: InventoryHarnessProps): React.JSX.Element {
  const [openItemId, setOpenItemId] = useState<string | null>(null);
  return createElement(InventoryPanel, { view, openItemId, onOpenItemChange: setOpenItemId,
    onUse: (instanceId, kind) => { setOpenItemId(null); onSelect(instanceId, kind); } });
}

function mountInventory(props: InventoryHarnessProps): MountedReact {
  const mount = mountReact(createElement(InventoryHarness, props));
  mounted.push(mount);
  return mount;
}

function rerenderInventory(mount: MountedReact, props: InventoryHarnessProps): void {
  act(() => mount.root.render(createElement(InventoryHarness, props)));
}

function pointerEventOf(type: string, pointerType: string, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, ...init });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  return event;
}

function escapeKey(): KeyboardEvent {
  return new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
}

function stubBox(element: Element, top: number, bottom: number): void {
  element.getBoundingClientRect = (): DOMRect => ({
    top, bottom, left: 0, right: 200, x: 0, y: top, width: 200, height: bottom - top, toJSON: () => ({}),
  });
}

describe("item controls", () => {
  it("closes the inline fallback on pointer and keyboard reactivation, and switches to another slot", () => {
    const popoverMethods = {
      show: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "showPopover"),
      hide: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "hidePopover"),
      toggle: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "togglePopover"),
    };
    Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
    Reflect.deleteProperty(HTMLElement.prototype, "hidePopover");
    Reflect.deleteProperty(HTMLElement.prototype, "togglePopover");
    const mount = mountInventory({ view: itemView(), onSelect: vi.fn() });
    const slots = [...mount.container.querySelectorAll<HTMLElement>(".item-slot")];
    const first = slots[0]!.querySelector<HTMLButtonElement>("button")!;
    const second = slots[1]!.querySelector<HTMLButtonElement>("button")!;
    act(() => first.click());
    expect(mount.container.querySelector<HTMLDivElement>(".item-card-popover")?.hidden).toBe(false);
    act(() => {
      dispatchReactEvent(first, pointerEventOf("pointerdown", "mouse"));
      dispatchReactEvent(first, new MouseEvent("click", { bubbles: true, detail: 1 }));
    });
    expect(mount.container.querySelector<HTMLDivElement>(".item-card-popover")?.hidden).toBe(true);
    expect(first.getAttribute("aria-expanded")).toBe("false");
    act(() => first.click());
    act(() => second.click());
    expect(first.getAttribute("aria-expanded")).toBe("false");
    expect(second.getAttribute("aria-expanded")).toBe("true");
    act(() => second.click());
    expect(mount.container.querySelector<HTMLDivElement>(".item-card-popover")?.hidden).toBe(true);
    expect(second.getAttribute("aria-expanded")).toBe("false");
    if (popoverMethods.show) Object.defineProperty(HTMLElement.prototype, "showPopover", popoverMethods.show);
    if (popoverMethods.hide) Object.defineProperty(HTMLElement.prototype, "hidePopover", popoverMethods.hide);
    if (popoverMethods.toggle) Object.defineProperty(HTMLElement.prototype, "togglePopover", popoverMethods.toggle);
  });

  it("keeps the fallback closed when focus leaves the card before the opener click", () => {
    const mount = mountInventory({ view: itemView(), onSelect: vi.fn() });
    const first = mount.container.querySelector<HTMLButtonElement>(".item-slot button")!;
    act(() => first.click());
    const heading = mount.container.querySelector<HTMLElement>(".item-card__name")!;
    act(() => heading.focus());
    act(() => dispatchReactEvent(first, pointerEventOf("pointerdown", "mouse")));
    act(() => first.focus());
    act(() => dispatchReactEvent(first, new MouseEvent("click", { bubbles: true, detail: 1 })));
    expect(first.getAttribute("aria-expanded")).toBe("false");
    expect(mount.container.querySelector<HTMLDivElement>(".item-card-popover")?.hidden).toBe(true);
  });

  it("does not reopen after native light dismiss whether beforetoggle precedes pointerdown or follows it", () => {
    const descriptors = {
      show: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "showPopover"),
      hide: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "hidePopover"),
      toggle: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "togglePopover"),
    };
    const show = vi.fn();
    const hide = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "showPopover", { configurable: true, value: show });
    Object.defineProperty(HTMLElement.prototype, "hidePopover", { configurable: true, value: hide });
    Object.defineProperty(HTMLElement.prototype, "togglePopover", { configurable: true, value: vi.fn() });
    try {
      for (const dismissFirst of [false, true]) {
        const mount = mountInventory({ view: itemView(), onSelect: vi.fn() });
        const opener = mount.container.querySelector<HTMLButtonElement>(".item-slot button")!;
        act(() => opener.click());
        const popover = mount.container.querySelector<HTMLElement>(".item-card-popover")!;
        const beforetoggle = (): Event => {
          const event = new Event("beforetoggle");
          Object.defineProperty(event, "newState", { value: "closed" });
          return event;
        };
        const callsBefore = show.mock.calls.length;
        if (dismissFirst) act(() => popover.dispatchEvent(beforetoggle()));
        act(() => dispatchReactEvent(opener, pointerEventOf("pointerdown", "mouse")));
        if (!dismissFirst) act(() => popover.dispatchEvent(beforetoggle()));
        act(() => dispatchReactEvent(opener, new MouseEvent("click", { bubbles: true, detail: 1 })));
        expect(opener.getAttribute("aria-expanded")).toBe("false");
        expect(show).toHaveBeenCalledTimes(callsBefore);
        mount.cleanup();
      }
    } finally {
      for (const [name, descriptor] of [["showPopover", descriptors.show], ["hidePopover", descriptors.hide], ["togglePopover", descriptors.toggle]] as const) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
        else Reflect.deleteProperty(HTMLElement.prototype, name);
      }
    }
  });

  it("clears focus tooltip suppression after a light dismiss without focus restoration", () => {
    const descriptors = {
      show: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "showPopover"),
      hide: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "hidePopover"),
    };
    Object.defineProperty(HTMLElement.prototype, "showPopover", { configurable: true, value: vi.fn() });
    Object.defineProperty(HTMLElement.prototype, "hidePopover", { configurable: true, value: vi.fn() });
    try {
      const mount = mountInventory({ view: itemView(), onSelect: vi.fn() });
      const slot = mount.container.querySelector<HTMLElement>(".item-slot")!;
      const opener = slot.querySelector<HTMLButtonElement>("button")!;
      act(() => opener.click());
      const popover = mount.container.querySelector<HTMLElement>(".item-card-popover")!;
      const beforetoggle = new Event("beforetoggle");
      Object.defineProperty(beforetoggle, "newState", { value: "closed" });
      act(() => popover.dispatchEvent(beforetoggle));
      act(() => opener.blur());
      act(() => opener.focus());
      expect(slot.querySelector("[role=tooltip]")).not.toBeNull();
    } finally {
      if (descriptors.show) Object.defineProperty(HTMLElement.prototype, "showPopover", descriptors.show);
      else Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
      if (descriptors.hide) Object.defineProperty(HTMLElement.prototype, "hidePopover", descriptors.hide);
      else Reflect.deleteProperty(HTMLElement.prototype, "hidePopover");
    }
  });

  it("renders icon slots with persistent descriptions and empty labels", () => {
    const mount = mountInventory({ view: itemView(), onSelect: vi.fn() });
    const slots = [...mount.container.querySelectorAll<HTMLElement>("li.item-slot")];
    expect(slots).toHaveLength(3);
    expect(mount.container.querySelector("h2.visually-hidden")?.textContent).toBe("アイテム（3枠）");
    expect(mount.container.querySelector(".item-inventory__label")?.textContent).toBe("持ち物");
    for (const slot of slots.slice(0, 3)) {
      const button = slot.querySelector<HTMLButtonElement>("button")!;
      expect(slot.querySelectorAll("button")).toHaveLength(1);
      expect(slot.querySelector("h3.visually-hidden")?.textContent).toBeTruthy();
      const kind = itemView().inventory.find((item) => ITEM_DESCRIPTIONS[item.kind].name === slot.querySelector("h3")?.textContent)?.kind;
      if (kind) expect(slot.querySelector(".item-slot__short")?.textContent).toBe(ITEM_SHORT_NAMES[kind]);
      expect(button.getAttribute("aria-describedby")).toBeTruthy();
      expect(slot.querySelectorAll("svg[aria-hidden='true']")).toHaveLength(1);
    }
    const descriptions = [...mount.container.querySelectorAll<HTMLElement>("[id^='item-description-']")];
    expect(descriptions[0]?.textContent).toContain(ITEM_DESCRIPTIONS["route-ticket"].effect);
    expect(descriptions[0]?.textContent).toContain(itemTiming("route-ticket"));
    const emptyMount = mountInventory({
      view: itemView({ inventory: [], usableItems: [], draft: { items: [] } }), onSelect: vi.fn(),
    });
    expect(emptyMount.container.querySelectorAll(".item-slot--empty .item-slot__empty")).toHaveLength(3);
  });

  it("keeps hint, unavailable reason, replacement note, and passive timing in persistent descriptions", () => {
    const view = itemView({
      inventory: [
        { id: "rapid-1", kind: "rapid" },
        { id: "adjust-1", kind: "roll-adjust" },
        { id: "certificate-1", kind: "delay-certificate" },
      ],
      draft: { items: [{ kind: "double", instanceId: "other" }] },
      usableItems: [
        { instanceId: "rapid-1", kind: "rapid", usable: true, reason: null, selected: false, recommended: false },
        { instanceId: "adjust-1", kind: "roll-adjust", usable: false, reason: "forced-turn", selected: false, recommended: true },
        { instanceId: "certificate-1", kind: "delay-certificate", usable: false, reason: "passive", selected: false, recommended: true },
      ],
      hints: { ...itemView().hints, rapidHeadsTowardYamanote: false },
    });
    const mount = mountInventory({ view, onSelect: vi.fn() });
    const textFor = (name: string): string => {
      const slot = [...mount.container.querySelectorAll<HTMLElement>(".item-slot")]
        .find((candidate) => candidate.querySelector("h3")?.textContent === name)!;
      const id = slot.querySelector("button")?.getAttribute("aria-describedby");
      return mount.container.querySelector(`#${id}`)?.textContent ?? "";
    };
    expect(textFor("快速券")).toContain("注意：現在の向きは山手線から遠ざかります。");
    expect(textFor("快速券")).toContain("ほかのアイテムを選択中です。使うと置き換わります。");
    expect(textFor("出目調整券±1")).toContain("遅延・寝過ごしのターンは使えない。");
    expect(textFor("遅延証明書")).toContain("持っているだけで効く。");
    expect(textFor("遅延証明書")).not.toContain("持っているだけで効くアイテムです");
  });

  it("shows and dismisses tooltips for hover and keyboard focus, respecting touch and modal Escape", () => {
    const mount = mountInventory({ view: itemView(), onSelect: vi.fn() });
    const slot = mount.container.querySelector<HTMLElement>(".item-slot")!;
    const button = slot.querySelector<HTMLButtonElement>("button")!;
    const enter = new MouseEvent("pointerover", { bubbles: true });
    Object.defineProperty(enter, "pointerType", { value: "mouse" });
    act(() => dispatchReactEvent(slot, enter));
    expect(slot.querySelector("[role=tooltip]")?.textContent).toContain(ITEM_DESCRIPTIONS["route-ticket"].effect);
    const bubble = vi.fn((event: KeyboardEvent) => expect(event.defaultPrevented).toBe(true));
    window.addEventListener("keydown", bubble);
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => { window.dispatchEvent(escape); });
    expect(escape.defaultPrevented).toBe(true);
    expect(slot.querySelector("[role=tooltip]")).toBeNull();
    const focus = new FocusEvent("focus", { bubbles: false });
    act(() => dispatchReactEvent(button, focus));
    expect(slot.querySelector("[role=tooltip]")).toBeNull();
    window.removeEventListener("keydown", bubble);
    act(() => slot.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body })));
    act(() => button.focus());
    expect(slot.querySelector("[role=tooltip]")).not.toBeNull();
    act(() => button.blur());
    expect(slot.querySelector("[role=tooltip]")).toBeNull();
  });

  it("hides the open slot tooltip, gives Escape to the card, then lets the other tooltip Escape dismiss", () => {
    const mount = mountInventory({ view: itemView(), onSelect: vi.fn() });
    const slots = [...mount.container.querySelectorAll<HTMLElement>(".item-slot")];
    const first = slots[0]!;
    const second = slots[1]!;
    const firstButton = first.querySelector<HTMLButtonElement>("button")!;
    act(() => firstButton.click());
    act(() => dispatchReactEvent(first, pointerEventOf("pointerover", "mouse")));
    act(() => firstButton.dispatchEvent(new FocusEvent("focus", { bubbles: false })));
    expect(first.querySelector("[role=tooltip]")).toBeNull();
    act(() => dispatchReactEvent(second, pointerEventOf("pointerover", "mouse")));
    expect(second.querySelector("[role=tooltip]")).not.toBeNull();
    const cardEscape = escapeKey();
    act(() => window.dispatchEvent(cardEscape));
    expect(cardEscape.defaultPrevented).toBe(true);
    expect(firstButton.getAttribute("aria-expanded")).toBe("false");
    expect(second.querySelector("[role=tooltip]")).not.toBeNull();
    expect(first.querySelector("[role=tooltip]")).toBeNull();
    const tooltipEscape = escapeKey();
    act(() => window.dispatchEvent(tooltipEscape));
    expect(tooltipEscape.defaultPrevented).toBe(true);
    expect(second.querySelector("[role=tooltip]")).toBeNull();
  });

  it("gives Escape to a card opened after another slot's tooltip registered its listener", () => {
    const mount = mountInventory({ view: itemView(), onSelect: vi.fn() });
    const slots = [...mount.container.querySelectorAll<HTMLElement>(".item-slot")];
    const first = slots[0]!;
    const second = slots[1]!;
    const firstButton = first.querySelector<HTMLButtonElement>("button")!;
    act(() => dispatchReactEvent(second, pointerEventOf("pointerover", "mouse")));
    expect(second.querySelector("[role=tooltip]")).not.toBeNull();
    act(() => dispatchReactEvent(firstButton, new MouseEvent("click", { bubbles: true, detail: 0 })));
    expect(firstButton.getAttribute("aria-expanded")).toBe("true");
    expect(second.querySelector("[role=tooltip]")).not.toBeNull();
    const cardEscape = escapeKey();
    act(() => window.dispatchEvent(cardEscape));
    expect(cardEscape.defaultPrevented).toBe(true);
    expect(firstButton.getAttribute("aria-expanded")).toBe("false");
    expect(second.querySelector("[role=tooltip]")).not.toBeNull();
    const tooltipEscape = escapeKey();
    act(() => window.dispatchEvent(tooltipEscape));
    expect(tooltipEscape.defaultPrevented).toBe(true);
    expect(second.querySelector("[role=tooltip]")).toBeNull();
  });

  it("keeps inventory tiles fixed-height and free of slot-specific motion", () => {
    const css: string = readFileSync("src/styles.css", "utf8");
    const rules: RegExpMatchArray[] = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    const slotRules: string[] = rules
      .filter((match) => /\.item-slot|\.item-inventory/.test(match[1]!))
      .map((match) => match[2]!);
    expect(slotRules.length).toBeGreaterThan(0);
    for (const declarations of slotRules) {
      expect(declarations).not.toMatch(/\b(?:transition|animation)\s*:/);
    }
    const tileRule = rules.find((match) => match[1]!.includes(".item-slot__button") && match[1]!.includes(".item-slot--empty"));
    expect(tileRule?.[2]).toMatch(/height:\s*56px/);
    expect(tileRule?.[2]).toMatch(/box-sizing:\s*border-box/);
  });

  it("ignores touch hover, yields Escape to a modal, and closes when the hovered item disappears", () => {
    const view = itemView();
    const mount = mountInventory({ view, onSelect: vi.fn() });
    const slot = mount.container.querySelector<HTMLElement>(".item-slot")!;
    const pointerEvent = (pointerType: string): MouseEvent => {
      const event = new MouseEvent("pointerover", { bubbles: true });
      Object.defineProperty(event, "pointerType", { value: pointerType });
      return event;
    };
    act(() => dispatchReactEvent(slot, pointerEvent("touch")));
    expect(slot.querySelector("[role=tooltip]")).toBeNull();
    act(() => dispatchReactEvent(slot, pointerEvent("mouse")));
    expect(slot.querySelector("[role=tooltip]")).not.toBeNull();
    const modal = document.createElement("dialog");
    modal.setAttribute("open", "");
    document.body.append(modal);
    const modalEscape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => window.dispatchEvent(modalEscape));
    expect(modalEscape.defaultPrevented).toBe(false);
    expect(slot.querySelector("[role=tooltip]")).not.toBeNull();
    modal.remove();
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => window.dispatchEvent(escape));
    expect(escape.defaultPrevented).toBe(true);
    expect(slot.querySelector("[role=tooltip]")).toBeNull();

    act(() => dispatchReactEvent(slot, new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body })));
    act(() => dispatchReactEvent(slot, pointerEvent("mouse")));
    expect(slot.querySelector("[role=tooltip]")).not.toBeNull();
    rerenderInventory(mount, {
      view: itemView({ inventory: [], usableItems: [], draft: { items: [] } }), onSelect: vi.fn(),
    });
    expect(mount.container.querySelector("[role=tooltip]")).toBeNull();
    // The emptied slot no longer owns Escape, so the draft handler behind it still gets the key.
    const staleEscape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => window.dispatchEvent(staleEscape));
    expect(staleEscape.defaultPrevented).toBe(false);
  });

  it("tracks a hover that starts after keyboard focus and hides once the pointer leaves both boxes", () => {
    const mount = mountInventory({ view: itemView(), onSelect: vi.fn() });
    const slot = mount.container.querySelector<HTMLElement>(".item-slot")!;
    const button = slot.querySelector<HTMLButtonElement>("button")!;
    act(() => button.focus());
    const tooltip = slot.querySelector<HTMLElement>("[role=tooltip]")!;
    expect(tooltip).not.toBeNull();
    stubBox(slot, 40, 96);
    stubBox(tooltip, 100, 160);
    act(() => dispatchReactEvent(button, pointerEventOf("pointerover", "mouse", { relatedTarget: document.body })));
    act(() => dispatchReactEvent(button, pointerEventOf("pointerout", "mouse", { relatedTarget: document.body, clientX: 50, clientY: 130 })));
    act(() => button.blur());
    // Focus has gone, but the pointer is over the tooltip: it stays (hoverable).
    expect(slot.querySelector("[role=tooltip]")).not.toBeNull();
    act(() => { window.dispatchEvent(pointerEventOf("pointermove", "mouse", { clientX: 50, clientY: 300 })); });
    expect(slot.querySelector("[role=tooltip]")).toBeNull();
    const escape = escapeKey();
    act(() => { window.dispatchEvent(escape); });
    expect(escape.defaultPrevented).toBe(false);
  });

  it("never moves a tooltip to another item when the inventory shifts, empties, or refills", () => {
    const usable = (instanceId: string, kind: ItemKind) => ({
      instanceId, kind, usable: true, reason: null, selected: false, recommended: true,
    });
    const viewOf = (items: { id: string; kind: ItemKind }[]): ItemSessionView => itemView({
      inventory: items,
      draft: { items: [] },
      usableItems: items.map((item) => usable(item.id, item.kind)) as ItemSessionView["usableItems"],
    });
    const first = { id: "item-1", kind: "double" as const };
    const second = { id: "item-2", kind: "rapid" as const };
    const refill = { id: "item-3", kind: "deadhead" as const };
    const onSelect = vi.fn();
    const mount = mountInventory({ view: viewOf([first, second]), onSelect });
    const firstSlot = mount.container.querySelector<HTMLElement>(".item-slot")!;
    act(() => dispatchReactEvent(firstSlot, pointerEventOf("pointerover", "mouse")));
    expect(firstSlot.querySelector("[role=tooltip]")?.textContent).toContain("倍速券");

    // The hovered item is used: the next item shifts into slot 1 and must not inherit the tooltip.
    rerenderInventory(mount, { view: viewOf([second]), onSelect });
    expect(mount.container.querySelector("[role=tooltip]")).toBeNull();
    const shiftedEscape = escapeKey();
    act(() => { window.dispatchEvent(shiftedEscape); });
    expect(shiftedEscape.defaultPrevented).toBe(false);

    // Focus the shifted item, then empty and refill the slot: nothing reappears without new hover or focus.
    const shiftedButton = mount.container.querySelector<HTMLButtonElement>(".item-slot button")!;
    act(() => shiftedButton.focus());
    expect(mount.container.querySelector("[role=tooltip]")?.textContent).toContain("快速券");
    rerenderInventory(mount, { view: viewOf([]), onSelect });
    expect(mount.container.querySelector("[role=tooltip]")).toBeNull();
    rerenderInventory(mount, { view: viewOf([refill]), onSelect });
    expect(mount.container.querySelector("[role=tooltip]")).toBeNull();
    const refillEscape = escapeKey();
    act(() => { window.dispatchEvent(refillEscape); });
    expect(refillEscape.defaultPrevented).toBe(false);
    // A real hover on the refilled slot still works.
    const refilledSlot = mount.container.querySelector<HTMLElement>(".item-slot")!;
    act(() => dispatchReactEvent(refilledSlot, pointerEventOf("pointerover", "mouse")));
    expect(refilledSlot.querySelector("[role=tooltip]")?.textContent).toContain("回送列車");
  });

  it("keeps a tooltip open over itself, skips pointer-press focus, dismisses on click, and removes its Escape listener", () => {
    const onSelect = vi.fn();
    const mount = mountInventory({ view: itemView(), onSelect });
    const slot = mount.container.querySelector<HTMLElement>(".item-slot")!;
    const button = slot.querySelector<HTMLButtonElement>("button")!;
    const pointer = (type: string, init: MouseEventInit = {}): MouseEvent => {
      const event = new MouseEvent(type, { bubbles: true, ...init });
      Object.defineProperty(event, "pointerType", { value: "mouse" });
      return event;
    };
    act(() => dispatchReactEvent(button, pointer("pointerover")));
    const tooltip = slot.querySelector<HTMLElement>("[role=tooltip]")!;
    expect(tooltip.getAttribute("aria-hidden")).toBe("true");
    expect(tooltip.querySelectorAll("button, a, [tabindex], h1, h2, h3, h4")).toHaveLength(0);
    // The tooltip takes no pointer events, so hovering it is tracked by position (jsdom has no layout: stub the boxes).
    const box = (top: number, bottom: number) => (): DOMRect => ({
      top, bottom, left: 0, right: 200, x: 0, y: top, width: 200, height: bottom - top, toJSON: () => ({}),
    });
    slot.getBoundingClientRect = box(40, 96);
    tooltip.getBoundingClientRect = box(100, 160);
    act(() => dispatchReactEvent(button, pointer("pointerout", { relatedTarget: document.body, clientX: 50, clientY: 130 })));
    expect(slot.querySelector("[role=tooltip]")).not.toBeNull();
    act(() => { window.dispatchEvent(pointer("pointermove", { clientX: 60, clientY: 150 })); });
    expect(slot.querySelector("[role=tooltip]")).not.toBeNull();
    act(() => { window.dispatchEvent(pointer("pointermove", { clientX: 60, clientY: 300 })); });
    expect(slot.querySelector("[role=tooltip]")).toBeNull();

    // A pointer press focuses the button without opening the tooltip, and the click dismisses it.
    act(() => dispatchReactEvent(button, pointer("pointerdown")));
    act(() => button.focus());
    expect(slot.querySelector("[role=tooltip]")).toBeNull();
    act(() => dispatchReactEvent(button, new MouseEvent("click", { bubbles: true })));
    expect(mount.container.querySelector(".item-card-popover")?.getAttribute("hidden")).toBeNull();
    act(() => mount.container.querySelector<HTMLButtonElement>(".item-card__action")?.click());
    expect(onSelect).toHaveBeenCalledWith("route-1", "route-ticket");
    expect(mount.container.querySelector(".item-card-popover")?.hasAttribute("hidden")).toBe(true);
    expect(slot.querySelector("[role=tooltip]")).toBeNull();
    act(() => button.blur());
    act(() => dispatchReactEvent(button, pointer("pointerout", { relatedTarget: document.body })));
    act(() => dispatchReactEvent(button, pointer("pointerover", { relatedTarget: document.body })));
    expect(slot.querySelector("[role=tooltip]")).not.toBeNull();

    const removed = vi.spyOn(window, "removeEventListener");
    mount.cleanup();
    expect(removed.mock.calls.some(([type, , options]) => type === "keydown" && options === true)).toBe(true);
    removed.mockRestore();
    const afterUnmount = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    window.dispatchEvent(afterUnmount);
    expect(afterUnmount.defaultPrevented).toBe(false);
  });

  it("renders accessible detail openers for selected, unavailable, and passive items", () => {
    const onSelect = vi.fn();
    const mount = mountInventory({ view: itemView(), onSelect });

    expect(mount.container.querySelectorAll(".item-slot")).toHaveLength(3);
    const inventory = mount.container.querySelector(".item-inventory__slots")!;
    expect(inventory.nextElementSibling?.classList.contains("item-card-popover")).toBe(true);
    expect(mount.container.querySelector("li.item-slot .item-card-popover")).toBeNull();
    expect(mount.container.querySelector(".item-card__name")).toBeNull();
    const selected = mount.container.querySelector<HTMLButtonElement>(".item-slot--selected button")!;
    expect(selected.getAttribute("aria-expanded")).toBe("false");
    expect(selected.getAttribute("aria-controls")).toBeTruthy();
    expect(selected.getAttribute("aria-describedby")).toBeTruthy();
    expect(selected.getAttribute("aria-pressed")).toBeNull();
    expect(selected.disabled).toBe(false);
    expect(selected.textContent).toContain("路線指定券（選択中）の詳細");
    const disabled = mount.container.querySelector<HTMLButtonElement>(".item-slot--unavailable button")!;
    expect(disabled.disabled).toBe(false);
    expect(disabled.getAttribute("aria-disabled")).toBeNull();
    expect(disabled.getAttribute("aria-describedby")).toBeTruthy();
    expect(mount.container.textContent).toContain("遅延・寝過ごしのターンは使えない");
    expect(mount.container.textContent).toContain("持っているだけで効く");
    const passiveButton = mount.container.querySelector<HTMLButtonElement>(".item-slot--passive button")!;
    expect(passiveButton.hasAttribute("aria-pressed")).toBe(false);
    expect(passiveButton.getAttribute("aria-disabled")).toBeNull();
    expect(passiveButton.disabled).toBe(false);
    expect(passiveButton.textContent).toContain("遅延証明書の詳細");
    expect(passiveButton.textContent).not.toContain("このアイテムを使う");
    expect(passiveButton.textContent).not.toContain("変更する");

    dispatchReactEvent(selected, new MouseEvent("click", { bubbles: true }));
    expect(mount.container.querySelector(".item-card__action")?.textContent).toBe("選択中・変更する");
    act(() => mount.container.querySelector<HTMLButtonElement>(".item-card__action")?.click());
    expect(onSelect).toHaveBeenCalledWith("route-1", "route-ticket");
    dispatchReactEvent(disabled!, new MouseEvent("click", { bubbles: true }));
    expect(mount.container.querySelector<HTMLButtonElement>(".item-card__action")?.disabled).toBe(true);
    expect(mount.container.querySelector(".item-card__reason")?.textContent).toContain("遅延・寝過ごしのターンは使えない");
    dispatchReactEvent(passiveButton, new MouseEvent("click", { bubbles: true }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(mount.container.querySelector(".item-card__action")).toBeNull();
    expect(mount.container.querySelector(".item-card-popover")?.textContent).toContain("持っているだけで効く");
    expect(mount.container.querySelector(".item-card-popover")?.textContent).not.toContain("持っているだけで効くアイテムです");
    rerenderInventory(mount, {
      view: itemView({ inventory: [], usableItems: [], draft: { items: [] } }), onSelect,
    });
    expect(mount.container.querySelectorAll(".item-slot--empty")).toHaveLength(3);
  });

  it("keeps another pre-roll item available so selecting it replaces the current draft", () => {
    const onSelect = vi.fn();
    const view = itemView({
      inventory: [{ id: "route-1", kind: "route-ticket" }, { id: "double-1", kind: "double" }],
      draft: { items: [{ kind: "route-ticket", instanceId: "route-1", serviceId: "line-b" }] },
      usableItems: [
        { instanceId: "route-1", kind: "route-ticket", usable: true, reason: null, selected: true, recommended: true },
        { instanceId: "double-1", kind: "double", usable: true, reason: null, selected: false, recommended: true },
      ],
    });
    const mount = mountInventory({ view, onSelect });

    expect(mount.container.textContent).toContain("ほかのアイテムを選択中です。使うと置き換わります。");
    const replaceButton = [...mount.container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.closest(".item-slot")?.textContent?.includes("倍速券"))!;
    expect(replaceButton.disabled).toBe(false);
    expect(replaceButton.getAttribute("aria-disabled")).not.toBe("true");
    act(() => replaceButton.click());
    expect(mount.container.querySelector(".item-card__note")?.textContent).toContain("ほかのアイテム");
    expect(mount.container.querySelector(".item-card__action")?.textContent).toBe("使う");
    act(() => mount.container.querySelector<HTMLButtonElement>(".item-card__action")?.click());
    dispatchReactEvent(replaceButton, new MouseEvent("click", { bubbles: true }));
    expect(onSelect).toHaveBeenCalledWith("double-1", "double");
  });

  it("groups route choices, highlights Yamanote, explains direction guidance, and commits a concrete service", () => {
    const { network, view, presentation } = routeDialogFixture("route-ticket");
    const onChoose = vi.fn();
    const mount = mountReact(createElement(ItemUseDialog, {
      kind: "route-ticket", instanceId: "choice-1", view, network, presentation,
      onChoose, onClose: vi.fn(),
    }));
    mounted.push(mount);

    expect(mount.container.textContent).toContain("路線指定券で山手線に乗れます");
    expect(mount.container.textContent).toContain("乗車時間ではなく");
    expect(mount.container.querySelector(".item-route-option--target")).not.toBeNull();
    expect(mount.container.textContent).toContain("正方向");
    expect(mount.container.textContent).toContain("短い方向はありません");
    expect(onChoose).not.toHaveBeenCalled();
    const yamanote = mount.container.querySelector<HTMLInputElement>("input[value='m-loop']")!;
    dispatchReactEvent(yamanote, new MouseEvent("click", { bubbles: true }));
    expect(onChoose).not.toHaveBeenCalled();
    const confirm = [...mount.container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "この路線に決める")!;
    dispatchReactEvent(confirm, new MouseEvent("click", { bubbles: true }));
    expect(onChoose).toHaveBeenCalledWith({ kind: "route-ticket", instanceId: "choice-1", serviceId: "m-loop" });
  });

  it("lets keyboard radio navigation finish before committing a direction choice", () => {
    const { network, view, presentation } = routeDialogFixture("direction-ticket");
    const onChoose = vi.fn();
    const mount = mountReact(createElement(ItemUseDialog, {
      kind: "direction-ticket", instanceId: "choice-1", view, network, presentation,
      onChoose, onClose: vi.fn(),
    }));
    mounted.push(mount);

    expect(mount.container.textContent).toContain("正方向");
    expect(mount.container.textContent).toContain("逆方向");
    const reverse = mount.container.querySelector<HTMLInputElement>("input[value='-1']")!;
    dispatchReactEvent(reverse, new MouseEvent("click", { bubbles: true }));
    expect(onChoose).not.toHaveBeenCalled();
    dispatchReactEvent([...mount.container.querySelectorAll("button")]
      .find((button) => button.textContent === "この方向に決める")!, new MouseEvent("click", { bubbles: true }));
    expect(onChoose).toHaveBeenCalledWith({ kind: "direction-ticket", instanceId: "choice-1", direction: -1 });
  });

  it("offers only legal adjustments, shows resulting pips, and continues with the chosen ticket", () => {
    const onContinue = vi.fn();
    const decision = {
      kind: "adjust" as const,
      turn: 1,
      rawRoll: 2,
      resolvedRide: { serviceId: "line-a", direction: 1 as const },
      choices: [{ delta: 1, instanceId: "adjust-1" }] as const,
      canContinue: true as const,
    };
    const mount = mountReact(createElement(RollAdjustment, { decision, onContinue }));
    mounted.push(mount);

    expect(mount.container.textContent).toContain("出目：2");
    expect(mount.container.textContent).toContain("出目 3、3マス進む");
    expect(mount.container.textContent).toContain("そのまま：出目 2、2マス進む");
    expect(mount.container.querySelectorAll(".item-dialog__hint")[1]?.textContent)
      .toBe("±1を選ぶと、同じ数字の出目調整券を1枚使います。");
    expect(mount.container.textContent).not.toContain("−1：");
    const plus = mount.container.querySelector<HTMLInputElement>("input[value='1']")!;
    dispatchReactEvent(plus, new MouseEvent("click", { bubbles: true }));
    const continueButton = [...mount.container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("出目3で続ける"))!;
    dispatchReactEvent(continueButton, new MouseEvent("click", { bubbles: true }));
    expect(onContinue).toHaveBeenCalledWith({ instanceId: "adjust-1", delta: 1 });
  });

  it("renders seven choices in magnitude order and continues with the matching ticket instance", () => {
    const onContinue = vi.fn();
    const decision = {
      kind: "adjust" as const,
      turn: 1,
      rawRoll: 4,
      resolvedRide: { serviceId: "line-a", direction: 1 as const },
      choices: [
        { delta: -3, instanceId: "adjust-3" },
        { delta: -2, instanceId: "adjust-2" },
        { delta: -1, instanceId: "adjust-1" },
        { delta: 1, instanceId: "adjust-1" },
        { delta: 2, instanceId: "adjust-2" },
        { delta: 3, instanceId: "adjust-3" },
      ] as const,
      canContinue: true as const,
    };
    const mount = mountReact(createElement(RollAdjustment, { decision, onContinue }));
    mounted.push(mount);

    const labels = [...mount.container.querySelectorAll<HTMLLabelElement>(".item-adjustment__choice")]
      .map((label) => label.textContent);
    expect(labels).toEqual([
      "−3：出目 1、1マス進む",
      "−2：出目 2、2マス進む",
      "−1：出目 3、3マス進む",
      "そのまま：出目 4、4マス進む",
      "+1：出目 5、5マス進む",
      "+2：出目 6、6マス進む",
      "+3：出目 7、7マス進む",
    ]);
    expect(mount.container.textContent).toContain("±1・±2・±3を選ぶと、同じ数字の出目調整券を1枚使います。");

    const plusThree = mount.container.querySelector<HTMLInputElement>('input[value="3"]')!;
    dispatchReactEvent(plusThree, new MouseEvent("click", { bubbles: true }));
    const continueButton = [...mount.container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "出目7で続ける")!;
    dispatchReactEvent(continueButton, new MouseEvent("click", { bubbles: true }));
    expect(onContinue).toHaveBeenCalledWith({ instanceId: "adjust-3", delta: 3 });
  });

  it("treats window Escape in the revealed-roll dialog as continue without adjustment", () => {
    const onContinue = vi.fn();
    const decision = {
      kind: "adjust" as const,
      turn: 1,
      rawRoll: 6,
      resolvedRide: { serviceId: "line-a", direction: 1 as const },
      choices: [{ delta: -1, instanceId: "adjust-1" }] as const,
      canContinue: true as const,
    };
    const mount = mountReact(createElement(RollAdjustment, { decision, onContinue }));
    mounted.push(mount);
    const dialog = mount.container.querySelector("dialog")!;
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(dialog.querySelector("h2"));
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => window.dispatchEvent(escape));
    expect(escape.defaultPrevented).toBe(true);
    expect(onContinue).toHaveBeenCalledWith(null);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it("closes an open effect chip card while the adjustment decision is open", () => {
    const models: readonly EffectChipModel[] = [{
      key: "delay:4#0", kind: "delay", text: "遅延は4ターン目に発動します", statusLine: "あと2ターン",
      label: "遅延 あと2", remainingTurns: 2, serviceId: null, lineBadge: null, countdown: null,
    }];
    const mount = mountReact(createElement(EffectChips, { models }));
    mounted.push(mount);
    const chip = mount.container.querySelector<HTMLButtonElement>(".effect-chip")!;
    act(() => chip.click());
    const card = mount.container.querySelector<HTMLElement>(".item-card-popover")!;
    expect(card.hidden).toBe(false);

    act(() => mount.root.render(createElement(EffectChips, { models, decisionOpen: true })));
    expect(card.hidden).toBe(true);
    expect(mount.container.querySelector(".effect-chip")?.getAttribute("aria-expanded")).toBe("false");

    act(() => mount.root.render(createElement(EffectChips, { models })));
    expect(card.hidden).toBe(true);
  });

  it("keeps the adjustment skip separate from continuing and splits its help from the caution", () => {
    const decision = {
      kind: "adjust" as const,
      turn: 1,
      rawRoll: 4,
      resolvedRide: { serviceId: "line-a", direction: 1 as const },
      choices: [{ delta: 1, instanceId: "adjust-1" }] as const,
      canContinue: true as const,
    };
    const mount = mountReact(createElement(RollAdjustment, { decision, onContinue: vi.fn(), onSkip: vi.fn(), canSkip: false }));
    mounted.push(mount);

    const primary = mount.container.querySelector(".item-adjustment__primary-actions")!;
    const secondary = mount.container.querySelector(".item-adjustment__secondary-actions")!;
    const skip = secondary.querySelector("button")!;
    expect(primary.querySelector("button")?.textContent).toBe("そのまま続ける");
    expect(skip.textContent).toBe("演出をスキップ");
    expect(skip.getAttribute("aria-disabled")).toBe("true");
    expect(mount.container.querySelector(".item-adjustment__escape-hint")?.textContent).toBe("Escapeキーでも「そのまま」で続けます。");
    expect(mount.container.querySelector(".item-adjustment__caution")?.textContent).toBe("出目を見た後はターンを取り消せません。");
  });

  it("names each legal adjustment with its pips, steps and landing station, and keeps select-then-confirm", () => {
    const onContinue = vi.fn();
    const decision = {
      kind: "adjust" as const,
      turn: 1,
      rawRoll: 4,
      resolvedRide: { serviceId: "line-a", direction: 1 as const },
      choices: [{ delta: -1, instanceId: "adjust-1" }, { delta: 1, instanceId: "adjust-1" }] as const,
      canContinue: true as const,
    };
    const landings = [
      { delta: -1 as const, pips: 3, stationId: "a", stationName: "渋谷", position: null, travelledSteps: 3, stopReason: "roll" as const },
      { delta: 0 as const, pips: 4, stationId: "b", stationName: "原宿", position: null, travelledSteps: 4, stopReason: "roll" as const },
      { delta: 1 as const, pips: 5, stationId: "c", stationName: "大宮", position: null, travelledSteps: 2, stopReason: "endpoint" as const },
    ];
    const mount = mountReact(createElement(RollAdjustment, { decision, landings, onContinue }));
    mounted.push(mount);

    const names = [...mount.container.querySelectorAll<HTMLLabelElement>(".item-adjustment__choice")]
      .map((label) => label.textContent);
    expect(names).toEqual([
      "−1：出目 3、3マス進む → 渋谷",
      "そのまま：出目 4、4マス進む → 原宿",
      "+1：出目 5、2マス進む → 大宮",
    ]);
    const separators = [...mount.container.querySelectorAll(".item-adjustment__separator")];
    expect(separators.map((separator) => separator.textContent)).toEqual(["：", "：", "："]);
    const plus = mount.container.querySelector<HTMLInputElement>("input[value='1']")!;
    dispatchReactEvent(plus, new MouseEvent("click", { bubbles: true }));
    expect(onContinue).not.toHaveBeenCalled();
    const continueButton = [...mount.container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "出目5で続ける")!;
    dispatchReactEvent(continueButton, new MouseEvent("click", { bubbles: true }));
    expect(onContinue).toHaveBeenCalledWith({ instanceId: "adjust-1", delta: 1 });
  });

  it("falls back to the stationless label for a choice without a landing", () => {
    const decision = {
      kind: "adjust" as const,
      turn: 1,
      rawRoll: 3,
      resolvedRide: { serviceId: "line-a", direction: 1 as const },
      choices: [{ delta: 1, instanceId: "adjust-1" }] as const,
      canContinue: true as const,
    };
    const landings = [
      { delta: 0 as const, pips: 3, stationId: "b", stationName: "原宿", position: null, travelledSteps: 3, stopReason: "roll" as const },
    ];
    const mount = mountReact(createElement(RollAdjustment, { decision, landings, onContinue: vi.fn() }));
    mounted.push(mount);

    const names = [...mount.container.querySelectorAll<HTMLLabelElement>(".item-adjustment__choice")]
      .map((label) => label.textContent);
    expect(names).toEqual(["そのまま：出目 3、3マス進む → 原宿", "+1：出目 4、4マス進む"]);
  });

  it("requires selecting a discard candidate before confirming its exact instance", () => {
    const onDiscard = vi.fn();
    const decision = {
      kind: "discard" as const,
      turn: 1,
      newItemInstanceId: "new-item",
      candidates: [
        { id: "held-a", kind: "route-ticket" as const },
        { id: "held-b", kind: "route-ticket" as const },
        { id: "held-c", kind: "rapid" as const },
        { id: "new-item", kind: "direction-ticket" as const },
      ],
    };
    const mount = mountReact(createElement(DiscardChoice, { decision, onDiscard }));
    mounted.push(mount);

    const cards = [...mount.container.querySelectorAll<HTMLElement>(".item-discard .item-card")];
    expect(cards).toHaveLength(4);
    expect(mount.container.textContent).toContain("新しく拾った");
    const radios = [...mount.container.querySelectorAll<HTMLInputElement>('.item-discard input[type="radio"]')];
    expect(radios).toHaveLength(4);
    expect(radios.every((radio) => !radio.checked)).toBe(true);
    expect(radios.every((radio) => radio.name === radios[0]?.name)).toBe(true);
    expect(radios.map((radio) => radio.getAttribute("aria-labelledby"))).toEqual(
      cards.map((card) => card.querySelector("h3")?.id),
    );
    const confirm = mount.container.querySelector<HTMLButtonElement>(".item-discard__confirm")!;
    expect(confirm.disabled).toBe(true);
    expect(confirm.textContent).toBe("捨てる");
    // The card itself is the choice: each one holds its radio and no separate 選ぶ control.
    expect(cards.map((card) => card.querySelector("input"))).toEqual(radios);
    expect(mount.container.querySelector(".item-discard__list")?.textContent).not.toContain("選ぶ");
    expect(mount.container.querySelectorAll(".item-card__action")).toHaveLength(0);
    expect(mount.container.querySelectorAll("button")).toHaveLength(1);
    expect(mount.container.querySelectorAll(".item-card__marker--new")).toHaveLength(1);
    expect(cards[3]?.querySelector(".item-card__name")?.textContent).toBe(ITEM_DESCRIPTIONS["direction-ticket"].name);
    expect(cards[3]?.querySelector(".item-card__marker--new")?.textContent).toBe("新しく拾った");
    const ids = [...mount.container.querySelectorAll<HTMLElement>("[id]")].map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    const escape = new Event("cancel", { cancelable: true });
    dispatchReactEvent(mount.container.querySelector("dialog")!, escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(onDiscard).not.toHaveBeenCalled();
    act(() => radios[2]!.click());
    expect(onDiscard).not.toHaveBeenCalled();
    expect(confirm.disabled).toBe(false);
    expect(confirm.textContent).toBe(`${ITEM_DESCRIPTIONS.rapid.name}を捨てる`);
    act(() => radios[1]!.click());
    expect(confirm.textContent).toBe(`${ITEM_DESCRIPTIONS["route-ticket"].name}を捨てる`);
    expect(radios[1]!.checked).toBe(true);
    expect(radios[0]!.checked).toBe(false);
    expect(onDiscard).not.toHaveBeenCalled();
    act(() => confirm.click());
    expect(onDiscard).toHaveBeenCalledWith("held-b");
    const secondMount = mountReact(createElement(DiscardChoice, { decision, onDiscard }));
    mounted.push(secondMount);
    const secondRadios = secondMount.container.querySelectorAll<HTMLInputElement>('.item-discard input[type="radio"]');
    act(() => secondRadios[0]!.click());
    act(() => secondMount.container.querySelector<HTMLButtonElement>(".item-discard__confirm")!.click());
    expect(onDiscard).toHaveBeenLastCalledWith("held-a");
  });

  it("opens focused discard choices with unchanged hints and optional announcement", () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    const decision = {
      kind: "discard" as const,
      turn: 1,
      newItemInstanceId: "new-item",
      candidates: [
        { id: "held-a", kind: "double" as const },
        { id: "held-b", kind: "rapid" as const },
        { id: "held-c", kind: "direction-ticket" as const },
        { id: "new-item", kind: "route-ticket" as const },
      ],
    };
    let mount: ReturnType<typeof mountReact>;
    try {
      mount = mountReact(createElement(DiscardChoice, { decision, onDiscard: vi.fn(), announcement: "新しいアイテムを拾いました" }));
      mounted.push(mount);
      expect(showModal).toHaveBeenCalledTimes(1);
    } finally {
      showModal.mockRestore();
    }
    expect(document.activeElement).toBe(mount.container.querySelector("h2"));
    expect(mount.container.textContent).toContain("持ち物がいっぱいです。捨てるアイテムを選び、確定してください。");
    expect(mount.container.textContent).toContain("選ぶだけではターンは確定しません。");
    expect(mount.container.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(mount.container.querySelector('[role="status"]')?.textContent).toBe("新しいアイテムを拾いました");

    const withoutAnnouncement = mountReact(createElement(DiscardChoice, { decision, onDiscard: vi.fn() }));
    mounted.push(withoutAnnouncement);
    expect(withoutAnnouncement.container.querySelectorAll('[role="status"]')).toHaveLength(0);
  });

  it("reopens the discard dialog when the browser forces it closed, but not after unmount", () => {
    const decision = {
      kind: "discard" as const,
      turn: 1,
      newItemInstanceId: "new-item",
      candidates: [
        { id: "held-a", kind: "double" as const },
        { id: "held-b", kind: "rapid" as const },
        { id: "held-c", kind: "direction-ticket" as const },
        { id: "new-item", kind: "route-ticket" as const },
      ],
    };
    const onDiscard = vi.fn();
    const mount = mountReact(createElement(DiscardChoice, { decision, onDiscard }));
    const dialog = mount.container.querySelector("dialog")!;
    const title = mount.container.querySelector("h2")!;
    mount.container.querySelector<HTMLInputElement>('.item-discard input[type="radio"]')!.focus();

    // A forced close request skips `cancel` and closes the modal directly.
    dialog.close();
    dispatchReactEvent(dialog, new Event("close"));

    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(title);
    expect(onDiscard).not.toHaveBeenCalled();

    mount.cleanup();
    expect(dialog.open).toBe(false);
    // The close event of the unmount cleanup arrives later and must not reopen the released dialog.
    document.body.append(dialog);
    dialog.dispatchEvent(new Event("close"));
    expect(dialog.open).toBe(false);
    dialog.remove();
  });
});

interface GamePanelHarnessProps { value: GamePanelProps }

function GamePanelHarness({ value }: GamePanelHarnessProps): React.JSX.Element {
  return createElement(GamePanel, value);
}

function panelValue(): GamePanelProps {
  const fixture = routeDialogFixture("route-ticket");
  return {
    session: fixture.session, network: fixture.network, lines: [], turnDisplay: displayFor(fixture.session, fixture.network,
      fixture.session.game.currentStationId, fixture.session.game.completedSegmentIds, fixture.view), requiredCount: 4,
    saveStatus: "saved", follow: true, speedLabel: "標準", presentationLevel: "all" as const, onCyclePresentation: vi.fn(), reducedMotion: false,
    onRoll: vi.fn(), onSkip: vi.fn(), onToggleFollow: vi.fn(), onCycleSpeed: vi.fn(), onNewGame: vi.fn(), onShowTitle: vi.fn(),
    onEditItemDraft: vi.fn(),
  };
}

function renderGamePanel(mount: MountedReact, value: GamePanelProps): void {
  act(() => mount.root.render(createElement(GamePanelHarness, { value })));
}

describe("GamePanel item card integration", () => {
  it("opens and cancels a route ticket dialog with focus returned to its slot opener", () => {
    const value = panelValue();
    const mount = mountReact(createElement(GamePanelHarness, { value }));
    mounted.push(mount);
    const opener = mount.container.querySelector<HTMLButtonElement>(".item-slot button")!;
    const focusOpener = vi.spyOn(opener, "focus");
    act(() => opener.click());
    expect(opener.getAttribute("aria-expanded")).toBe("true");
    act(() => mount.container.querySelector<HTMLButtonElement>(".item-card__action")?.click());
    expect(mount.container.querySelector<HTMLElement>(".item-card-popover")?.hasAttribute("hidden")).toBe(true);
    expect(focusOpener).toHaveBeenCalledWith({ preventScroll: true });
    expect(mount.container.querySelector(".item-dialog")).not.toBeNull();
    act(() => mount.container.querySelector<HTMLButtonElement>(".item-dialog button")?.click());
    expect(mount.container.querySelector(".item-dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("rejects activation when the latest item view is no longer idle", () => {
    const value = panelValue();
    const mount = mountReact(createElement(GamePanelHarness, { value }));
    mounted.push(mount);
    const opener = mount.container.querySelector<HTMLButtonElement>(".item-slot button")!;
    act(() => opener.click());
    const updated: GamePanelProps = { ...value, turnDisplay: { ...value.turnDisplay, itemView: { ...value.turnDisplay.itemView!, phase: "animating" } } };
    renderGamePanel(mount, updated);
    const action = mount.container.querySelector<HTMLButtonElement>(".item-card__action")!;
    expect(action.disabled).toBe(false);
    act(() => action.click());
    expect(value.onEditItemDraft).not.toHaveBeenCalled();
    expect(opener.getAttribute("aria-expanded")).toBe("true");
  });

  it("hides the card before an automatic adjustment dialog opens without restoring slot focus", () => {
    const value = panelValue();
    const mount = mountReact(createElement(GamePanelHarness, { value }));
    mounted.push(mount);
    const opener = mount.container.querySelector<HTMLButtonElement>(".item-slot button")!;
    act(() => opener.click());
    const seenHidden: boolean[] = [];
    const descriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "show");
    Object.defineProperty(HTMLDialogElement.prototype, "show", {
      configurable: true,
      value(this: HTMLDialogElement) {
        seenHidden.push(mount.container.querySelector<HTMLElement>(".item-card-popover")?.hasAttribute("hidden") ?? false);
        this.setAttribute("open", "");
      },
    });
    try {
      const adjustedView: ItemSessionView = { ...value.turnDisplay.itemView!, decision: {
        kind: "adjust", turn: 1, rawRoll: 2, resolvedRide: { serviceId: "line-a", direction: 1 },
        choices: [{ delta: 1, instanceId: "adjust-1" }] as const, canContinue: true,
      } };
      renderGamePanel(mount, { ...value, turnDisplay: { ...value.turnDisplay, itemView: adjustedView, decision: adjustedView.decision } });
      expect(seenHidden).toEqual([true]);
      expect(document.activeElement).not.toBe(opener);
      expect(opener.getAttribute("aria-expanded")).toBe("false");
      renderGamePanel(mount, value);
      expect(mount.container.querySelector<HTMLElement>(".item-card-popover")?.hasAttribute("hidden")).toBe(true);
    } finally {
      if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, "show", descriptor);
    }
  });

  it("keeps an open menu across a decision and enforces card, log, and menu exclusion", () => {
    const value = panelValue();
    const mount = mountReact(createElement(GamePanelHarness, { value }));
    mounted.push(mount);
    const opener = mount.container.querySelector<HTMLButtonElement>(".item-slot button")!;
    act(() => opener.click());
    act(() => mount.container.querySelector<HTMLButtonElement>(".game-panel__log-trigger")?.click());
    expect(mount.container.querySelector<HTMLElement>(".item-card-popover")?.hasAttribute("hidden")).toBe(true);
    expect(mount.container.querySelector<HTMLButtonElement>(".game-panel__log-trigger")?.getAttribute("aria-expanded")).toBe("true");
    const decisionView: ItemSessionView = { ...value.turnDisplay.itemView!, decision: {
      kind: "adjust", turn: 1, rawRoll: 2, resolvedRide: { serviceId: "line-a", direction: 1 },
      choices: [{ delta: 1, instanceId: "adjust-1" }] as const, canContinue: true,
    } };
    renderGamePanel(mount, { ...value, turnDisplay: { ...value.turnDisplay, itemView: decisionView, decision: decisionView.decision } });
    expect(mount.container.querySelector(".game-panel")?.hasAttribute("inert")).toBe(true);
    expect(mount.container.querySelector<HTMLButtonElement>(".game-panel__log-trigger")?.getAttribute("aria-expanded")).toBe("true");
    renderGamePanel(mount, value);
    expect(mount.container.querySelector(".game-panel")?.hasAttribute("inert")).toBe(false);
    act(() => mount.container.querySelector<HTMLButtonElement>(".game-panel__menu-trigger")?.click());
    expect(mount.container.querySelector<HTMLElement>(".game-panel__log")?.hidden).toBe(true);
    expect(mount.container.querySelector<HTMLElement>(".game-panel__menu")?.hidden).toBe(false);
    const menuDecisionView: ItemSessionView = { ...value.turnDisplay.itemView!, decision: {
      kind: "adjust", turn: 1, rawRoll: 2, resolvedRide: { serviceId: "line-a", direction: 1 },
      choices: [{ delta: 1, instanceId: "adjust-1" }] as const, canContinue: true,
    } };
    renderGamePanel(mount, { ...value, turnDisplay: { ...value.turnDisplay, itemView: menuDecisionView, decision: menuDecisionView.decision } });
    expect(mount.container.querySelector<HTMLButtonElement>(".game-panel__menu-trigger")?.getAttribute("aria-expanded")).toBe("true");
    renderGamePanel(mount, value);
    act(() => opener.click());
    expect(mount.container.querySelector<HTMLElement>(".game-panel__menu")?.hidden).toBe(true);
    expect(mount.container.querySelector<HTMLElement>(".item-card-popover")?.hasAttribute("hidden")).toBe(false);
    expect(mount.container.querySelectorAll(".game-panel [role=status]")).toHaveLength(1);
  });

  it("closes a removed item card and focuses the dice button", () => {
    const value = panelValue();
    const mount = mountReact(createElement(GamePanelHarness, { value }));
    mounted.push(mount);
    const opener = mount.container.querySelector<HTMLButtonElement>(".item-slot button")!;
    act(() => opener.click());
    const removedView: ItemSessionView = { ...value.turnDisplay.itemView!, inventory: [], usableItems: [] };
    renderGamePanel(mount, { ...value, turnDisplay: { ...value.turnDisplay, itemView: removedView } });
    expect(mount.container.querySelector<HTMLElement>(".item-card-popover")?.hasAttribute("hidden")).toBe(true);
    expect(mount.container.querySelector(".game-panel__roll")).toBe(document.activeElement);
  });
});

it("coordinates the modal announcement, focuses the adjustment heading, then restores roll focus", async () => {
  const { act } = await import("react");
  const { GamePanel } = await import("../../src/features/game/components/GamePanel");
  const { beginItemTurn, finishItemTurn } = await import("../../src/features/game/engine");
  const { resumeSession } = await import("../../src/features/game/gameSession");
  const network = buildRailwayNetwork(multiServiceInput());
  const config = { ...multiConfig(), itemPolicy: { ...ITEM_GAME_CONFIG.itemPolicy!, dropChancePerMille: 0 } };
  const base = { ...createItemGame(config, "focus-adjust", network), inventory: [{ id: "adjust", kind: "roll-adjust" as const }] };
  const pending = beginItemTurn(base, { items: [] }, network).state;
  const session = resumeSession(pending, network);
  const common = { network, lines: [],
    requiredCount: 4, saveStatus: "saved" as const, follow: true, speedLabel: "省略", presentationLevel: "all" as const, onCyclePresentation: vi.fn(), reducedMotion: true,
    onRoll: vi.fn(), onSkip: vi.fn(), onToggleFollow: vi.fn(), onCycleSpeed: vi.fn(), onNewGame: vi.fn(), onShowTitle: vi.fn() };
  const view = itemSessionView(session, network);
  const mount = mountReact(createElement(GamePanel, { ...common, session, turnDisplay: displayFor(session, network, session.game.currentStationId, [], view) }));
  mounted.push(mount);
  expect(document.activeElement?.textContent).toBe("出目を調整しますか？");
  expect(mount.container.querySelectorAll("[role=status]")).toHaveLength(1);
  expect(mount.container.querySelector(".game-panel__save")?.hasAttribute("role")).toBe(false);
  expect(mount.container.querySelector("dialog [role=status]")?.textContent).toContain("出目は");
  const completed = resumeSession(finishItemTurn(pending, null, network).state, network);
  const completedView = itemSessionView(completed, network);
  act(() => mount.root.render(createElement(GamePanel, { ...common, session: completed, turnDisplay: displayFor(completed, network, completed.game.currentStationId, [], completedView) })));
  expect(document.activeElement).toBe(mount.container.querySelector(".game-panel__roll"));
  expect(mount.container.querySelectorAll("[role=status]")).toHaveLength(1);
  expect(mount.container.querySelector(".game-panel__save")?.hasAttribute("role")).toBe(false);
  expect(mount.container.querySelector("[role=status]")?.textContent).toContain("サイコロを振れます");
});

it("keeps exactly one game-panel status region in legacy mode", async () => {
  const { GamePanel } = await import("../../src/features/game/components/GamePanel");
  const { createGame } = await import("../../src/features/game/engine");
  const { resumeSession } = await import("../../src/features/game/gameSession");
  const network = buildRailwayNetwork(multiServiceInput());
  const game = createGame(multiConfig(), "legacy-status", network);
  const session = resumeSession(game, network);
  const turnDisplay = displayFor(session, network);
  const mount = mountReact(createElement(GamePanel, {
    network, lines: [], session, turnDisplay,
    requiredCount: 4, saveStatus: "saved", follow: true, speedLabel: "標準", presentationLevel: "all" as const, onCyclePresentation: vi.fn(), reducedMotion: false,
    onRoll: vi.fn(), onSkip: vi.fn(), onToggleFollow: vi.fn(), onCycleSpeed: vi.fn(), onNewGame: vi.fn(), onShowTitle: vi.fn(),
  }));
  mounted.push(mount);
  expect(mount.container.querySelectorAll(".game-panel [role=status]")).toHaveLength(1);
  expect(mount.container.querySelector(".game-panel [role=status]")?.textContent).toBe(turnDisplay.announcement);
  expect(mount.container.querySelector(".game-panel__save")?.hasAttribute("role")).toBe(false);
  expect(mount.container.querySelector(".game-panel__save")?.textContent).toContain("セーブ: 自動保存済み");
  expect(mount.container.querySelector(".game-panel__save > button.save-status__trigger")).not.toBeNull();
  expect(mount.container.querySelector(".game-panel__save .save-status__popover")).toBeNull();
  expect(mount.container.querySelector(".game-panel .save-status__popover")?.textContent).toContain("自動保存済みです。");
});

it("feeds the HUD displayed values and the supplied required count, and hides chips while moving", async () => {
  const { act } = await import("react");
  const { GamePanel } = await import("../../src/features/game/components/GamePanel");
  const { resumeSession } = await import("../../src/features/game/gameSession");
  const network = buildRailwayNetwork(multiServiceInput());
  const base = createItemGame({ ...multiConfig(), itemPolicy: ITEM_GAME_CONFIG.itemPolicy! }, "hud-displayed", network);
  const game = { ...base, effects: { delayDueTurns: [3], suspensions: [], detourPending: true, oversleepPending: true } };
  const idle = resumeSession(game, network);
  const common = { network, lines: [], requiredCount: 4,
    saveStatus: "saved" as const, follow: true, speedLabel: "標準", presentationLevel: "all" as const, onCyclePresentation: vi.fn(), reducedMotion: false,
    onRoll: vi.fn(), onSkip: vi.fn(), onToggleFollow: vi.fn(), onCycleSpeed: vi.fn(), onNewGame: vi.fn(), onShowTitle: vi.fn() };
  type PanelProps = Parameters<typeof GamePanel>[0];
  function Harness({ value }: { value: PanelProps }): React.JSX.Element {
    return createElement(GamePanel, value);
  }
  const idleView = itemSessionView(idle, network);
  const mount = mountReact(createElement(Harness, { value: { ...common, session: idle,
    turnDisplay: displayFor(idle, network, "a", targetSegmentIds(idle.game.config, network).slice(0, 2), idleView) } }));
  mounted.push(mount);
  const stat = (name: string): string | null | undefined => mount.container.querySelector(`[data-stat=${name}]`)?.textContent;
  expect(stat("station")).toBe("駅a");
  expect(stat("progress")).toBe("2/4");
  const logTrigger = mount.container.querySelector<HTMLButtonElement>(".game-panel__log-trigger")!;
  dispatchReactEvent(logTrigger, new MouseEvent("click", { bubbles: true }));
  const routeSummary = mount.container.querySelector<HTMLDetailsElement>(".game-panel__route-summary")!;
  routeSummary.open = true;
  expect(routeSummary.querySelector("h2")?.textContent).toBe("山手線の未踏破区間（4）");
  const bars = mount.container.querySelectorAll(".game-panel [role=progressbar]");
  expect(bars).toHaveLength(1);
  expect([bars[0]!.getAttribute("aria-valuenow"), bars[0]!.getAttribute("aria-valuemax")]).toEqual(["2", "4"]);
  const chips = mount.container.querySelector(".game-panel [aria-label='続いている効果']");
  expect([...chips!.querySelectorAll(".effect-chip__label")].map((label) => label.textContent)).toEqual(["遅延 あと3", "寄り道", "寝過ごし"]);
  expect(chips!.textContent).toContain("遅延：3ターン目に発動（あと3ターン）");
  const log = mount.container.querySelector("[aria-label='ターンのログ']")!;
  const effectTextList = log.querySelector("[aria-label='効果の説明']")!;
  expect([...effectTextList.querySelectorAll("li")].map((item) => item.textContent)).toEqual([
    "遅延：3ターン目に発動（あと3ターン）",
    "寄り道：次に別の路線へ乗り換えられる駅で発動します",
    "寝過ごし：次のターンは終点まで（環状線は6駅）進みます",
  ]);
  expect((effectTextList as HTMLElement).hidden).toBe(false);
  expect(effectTextList.querySelectorAll(".visually-hidden, [hidden]")).toHaveLength(0);
  expect(log.querySelectorAll("[aria-label='続いている効果']")).toHaveLength(0);
  expect(mount.container.querySelectorAll("[aria-label='続いている効果']")).toHaveLength(1);
  const moving = { ...idle, phase: "animating" as const };
  const roll = mount.container.querySelector(".game-panel__roll");
  const movingView = itemSessionView(moving, network);
  act(() => mount.root.render(createElement(Harness, { value: { ...common, session: moving, turnDisplay: displayFor(moving, network, "b", targetSegmentIds(moving.game.config, network).slice(0, 3), movingView, false) } })));
  expect(mount.container.querySelector(".game-panel__roll")).toBe(roll);
  expect(stat("station")).toBe("駅b");
  expect(stat("progress")).toBe("3/4");
  expect(mount.container.querySelector("[role=progressbar]")?.getAttribute("aria-valuenow")).toBe("3");
  expect(mount.container.querySelector("[aria-label='続いている効果']")).toBeNull();
  const skip = [...mount.container.querySelectorAll("button")].find((button) => button.textContent === "演出をスキップ")!;
  expect(skip.textContent).toBe("演出をスキップ");
  expect(skip.disabled).toBe(false);
  dispatchReactEvent(skip, new MouseEvent("click", { bubbles: true }));
  expect(common.onSkip).toHaveBeenCalledTimes(1);
});

it("shows historical outcomes separately from countdowns, including the all-suspended fallback", async () => {
  const { ItemEventNotice } = await import("../../src/features/game/components/ItemEventNotice");
  const { resumeSession } = await import("../../src/features/game/gameSession");
  const { playItemTurn } = await import("../../src/features/game/engine");
  const network = buildRailwayNetwork(multiServiceInput());
  const config = { ...multiConfig(), itemPolicy: { ...ITEM_GAME_CONFIG.itemPolicy!, dropChancePerMille: 1000,
    harmfulChancePercent: 100, harmfulKinds: ["delay"] as const } };
  const game = playItemTurn(createItemGame(config, "notice-delay", network), {}, network).state;
  const session = resumeSession(game, network);
  const last = session.lastMove!;
  const record = last.itemRecord!;
  const presentation = createPresentationResolver(network);
  const mount = mountReact(createElement(ItemEventNotice, {
    view: itemSessionView(session, network)!, turn: game.turn, network, presentation,
    lastMove: { ...last, itemRecord: { ...record, landingSnapshot: { ...record.landingSnapshot!, suspensionIgnored: true } } },
  }));
  mounted.push(mount);
  expect(mount.container.querySelector("[aria-label='前のターンの結果']")?.textContent).toContain("4ターン目に発動（あと3ターン）");
  expect(mount.container.querySelector("[aria-label='続いている効果']")?.textContent).toContain("あと3ターン");
  const withoutEffects = mountReact(createElement(ItemEventNotice, {
    view: itemSessionView(session, network)!, turn: game.turn, network, presentation,
    lastMove: session.lastMove, showEffects: false,
  }));
  mounted.push(withoutEffects);
  expect(withoutEffects.container.querySelector("[aria-label='続いている効果']")).toBeNull();
  expect(mount.container.textContent).toContain("この駅では候補がすべて運休のため、運休を無視して抽選しました");
  expect(mount.container.querySelectorAll("[role=status], [aria-live]")).toHaveLength(0);
});

describe("GamePanel presented-decision handoffs and action guards", () => {
  const locked = (value: GamePanelProps, overrides: Partial<GamePanelProps["turnDisplay"]> = {}): GamePanelProps => ({
    ...value, turnDisplay: { ...value.turnDisplay, canRoll: false, canSkip: true, itemUseLocked: true, ...overrides } });
  const adjustDecision: NonNullable<ItemSessionView["decision"]> = {
    kind: "adjust", turn: 1, rawRoll: 2, resolvedRide: { serviceId: "line-a", direction: 1 },
    choices: [{ delta: 1, instanceId: "adjust-1" }] as const, canContinue: true,
  };
  const slotButton = (mount: MountedReact, index: number): HTMLButtonElement =>
    mount.container.querySelectorAll<HTMLButtonElement>(".item-slot button")[index]!;
  const reactProps = (element: Element): { onClick: () => void } => {
    const key = Object.keys(element).find((name) => name.startsWith("__reactProps"))!;
    return (element as unknown as Record<string, { onClick: () => void }>)[key]!;
  };
  function doublePanel(): GamePanelProps {
    const value = panelValue();
    const view = { ...value.turnDisplay.itemView!, draft: { items: [] },
      inventory: [{ id: "double-1", kind: "double" as const }, { id: "certificate-1", kind: "delay-certificate" as const }],
      usableItems: [
        { instanceId: "double-1", kind: "double" as const, usable: true, reason: null, selected: false, recommended: true },
        { instanceId: "certificate-1", kind: "delay-certificate" as const, usable: false, reason: "passive" as const, selected: false, recommended: false },
      ] } as ItemSessionView;
    return { ...value, turnDisplay: { ...value.turnDisplay, itemView: view } };
  }

  it("does not permit item use while the display is locked although the engine view is idle", () => {
    const value = doublePanel();
    expect(value.turnDisplay.itemView!.phase).toBe("idle");
    const mount = mountReact(createElement(GamePanelHarness, { value }));
    mounted.push(mount);
    act(() => slotButton(mount, 0).click());
    const action = mount.container.querySelector<HTMLButtonElement>(".item-card__action")!;
    expect([action.textContent, action.disabled]).toEqual(["使う", false]);
    renderGamePanel(mount, locked(value));
    expect([action.textContent, action.disabled]).toEqual(["演出中は使えません", true]);
    act(() => action.click());
    expect(value.onEditItemDraft).not.toHaveBeenCalled();
    renderGamePanel(mount, value);
    expect([action.textContent, action.disabled]).toEqual(["使う", false]);
    act(() => action.click());
    expect(value.onEditItemDraft).toHaveBeenCalledExactlyOnceWith({ items: [{ kind: "double", instanceId: "double-1" }] });
  });

  it("ignores a use callback captured before the lock began", () => {
    const value = doublePanel();
    const mount = mountReact(createElement(GamePanelHarness, { value }));
    mounted.push(mount);
    act(() => slotButton(mount, 0).click());
    const staleUse = reactProps(mount.container.querySelector(".item-card__action")!).onClick;
    renderGamePanel(mount, locked(value));
    act(() => staleUse());
    expect(value.onEditItemDraft).not.toHaveBeenCalled();
    renderGamePanel(mount, value);
    act(() => staleUse());
    expect(value.onEditItemDraft).toHaveBeenCalledTimes(1);
  });

  it("ignores a route choice made after the lock began", () => {
    const onEditItemDraft = vi.fn();
    const value: GamePanelProps = { ...panelValue(), onEditItemDraft };
    const mount = mountReact(createElement(GamePanelHarness, { value }));
    mounted.push(mount);
    act(() => slotButton(mount, 0).click());
    act(() => mount.container.querySelector<HTMLButtonElement>(".item-card__action")?.click());
    act(() => mount.container.querySelector<HTMLInputElement>(".item-dialog input[type=radio]")!.click());
    const choose = [...mount.container.querySelectorAll<HTMLButtonElement>(".item-dialog button")]
      .find((button) => button.textContent === "この路線に決める")!;
    expect(choose.disabled).toBe(false);
    renderGamePanel(mount, locked(value));
    act(() => choose.click());
    expect(value.onEditItemDraft).not.toHaveBeenCalled();
    expect(mount.container.querySelector(".item-dialog")).not.toBeNull();
    renderGamePanel(mount, value);
    act(() => choose.click());
    expect(onEditItemDraft).toHaveBeenCalledTimes(1);
    expect(onEditItemDraft.mock.calls[0]?.[0]).toMatchObject({ items: [{ kind: "route-ticket", instanceId: "choice-1" }] });
    expect(mount.container.querySelector(".item-dialog")).toBeNull();
  });

  it("clears no draft by button or Escape while locked", () => {
    const value = panelValue();
    const draftView = { ...value.turnDisplay.itemView!, draft: { items: [{ kind: "double" as const, instanceId: "double-1" }] } };
    const draftValue: GamePanelProps = { ...value, turnDisplay: { ...value.turnDisplay, itemView: draftView } };
    const mount = mountReact(createElement(GamePanelHarness, { value: draftValue }));
    mounted.push(mount);
    const escape = (): KeyboardEvent => {
      const event = escapeKey();
      act(() => window.dispatchEvent(event));
      return event;
    };
    const clear = (): HTMLButtonElement => [...mount.container.querySelectorAll("button")].find((button) => button.textContent === "選択を解除")!;
    const staleClear = reactProps(clear()).onClick;
    renderGamePanel(mount, locked(draftValue));
    expect(clear().disabled).toBe(true);
    act(() => staleClear());
    expect(escape().defaultPrevented).toBe(false);
    expect(value.onEditItemDraft).not.toHaveBeenCalled();
    renderGamePanel(mount, draftValue);
    expect(escape().defaultPrevented).toBe(true);
    expect(value.onEditItemDraft).toHaveBeenCalledExactlyOnceWith({ items: [] });
  });

  it("keeps public passive and unusable items inspectable while locked", () => {
    const value = locked(doublePanel());
    const mount = mountReact(createElement(GamePanelHarness, { value }));
    mounted.push(mount);
    act(() => slotButton(mount, 1).click());
    const card = mount.container.querySelector<HTMLElement>(".item-card-popover")!;
    expect(slotButton(mount, 1).getAttribute("aria-expanded")).toBe("true");
    expect(card.textContent).toContain("遅延証明書");
    expect(card.querySelector(".item-card__action")).toBeNull();
    act(() => slotButton(mount, 0).click());
    expect(slotButton(mount, 0).getAttribute("aria-expanded")).toBe("true");
    expect(slotButton(mount, 1).getAttribute("aria-expanded")).toBe("false");
    expect(mount.container.querySelector(".item-card__action")?.textContent).toBe("演出中は使えません");
    expect(mount.container.querySelector<HTMLButtonElement>(".item-card__action")?.disabled).toBe(true);
  });

  it("closes a card and swaps the live region when only the presented decision opens", () => {
    const value = panelValue();
    const mount = mountReact(createElement(GamePanelHarness, { value }));
    mounted.push(mount);
    act(() => slotButton(mount, 0).click());
    expect(mount.container.querySelectorAll("[role=status]")).toHaveLength(1);
    expect(mount.container.querySelector(".game-panel > [role=status]")).not.toBeNull();
    // The masked item view carries no decision; only the presented one does.
    expect(value.turnDisplay.itemView!.decision).toBeNull();
    renderGamePanel(mount, { ...value, turnDisplay: { ...value.turnDisplay, decision: adjustDecision, announcement: "出目は2です" } });
    expect(slotButton(mount, 0).getAttribute("aria-expanded")).toBe("false");
    expect(mount.container.querySelector<HTMLElement>(".item-card-popover")?.hasAttribute("hidden")).toBe(true);
    expect(mount.container.querySelectorAll("[role=status]")).toHaveLength(1);
    expect(mount.container.querySelector(".game-panel > [role=status]")).toBeNull();
    expect(mount.container.querySelector("dialog [role=status]")?.textContent).toBe("出目は2です");
    renderGamePanel(mount, value);
    expect(mount.container.querySelectorAll("[role=status]")).toHaveLength(1);
    expect(mount.container.querySelector(".game-panel > [role=status]")).not.toBeNull();
  });

  it("keeps an open log and menu across a presented decision with a masked item view", () => {
    const value = panelValue();
    const mount = mountReact(createElement(GamePanelHarness, { value }));
    mounted.push(mount);
    const trigger = (name: string): HTMLButtonElement => mount.container.querySelector<HTMLButtonElement>(name)!;
    act(() => trigger(".game-panel__log-trigger").click());
    renderGamePanel(mount, { ...value, turnDisplay: { ...value.turnDisplay, decision: adjustDecision } });
    expect(trigger(".game-panel__log-trigger").getAttribute("aria-expanded")).toBe("true");
    renderGamePanel(mount, value);
    act(() => trigger(".game-panel__menu-trigger").click());
    renderGamePanel(mount, { ...value, turnDisplay: { ...value.turnDisplay, decision: adjustDecision } });
    expect(trigger(".game-panel__menu-trigger").getAttribute("aria-expanded")).toBe("true");
    expect(mount.container.querySelector<HTMLElement>(".game-panel__log")?.hidden).toBe(true);
  });

  it("parks focus on the aria-disabled dice after adjustment teardown and spends the final restore when interaction returns", () => {
    const value = panelValue();
    const decided = locked(value, { decision: adjustDecision });
    const mount = mountReact(createElement(GamePanelHarness, { value: decided }));
    mounted.push(mount);
    const dice = mount.container.querySelector<HTMLButtonElement>(".game-panel__roll")!;
    expect(document.activeElement?.textContent).toBe("出目を調整しますか？");
    renderGamePanel(mount, locked(value));
    expect(mount.container.querySelector("dialog")).toBeNull();
    expect(document.activeElement).toBe(dice);
    expect([dice.getAttribute("aria-disabled"), dice.disabled]).toEqual(["true", false]);
    // The restore request stays pending: focus is reclaimed once rolling is possible again.
    const menuTrigger = mount.container.querySelector<HTMLButtonElement>(".game-panel__menu-trigger")!;
    menuTrigger.focus();
    renderGamePanel(mount, locked(value));
    expect(document.activeElement).toBe(menuTrigger);
    renderGamePanel(mount, value);
    expect(document.activeElement).toBe(dice);
    expect(dice.getAttribute("aria-disabled")).toBe("false");
    menuTrigger.focus();
    renderGamePanel(mount, value);
    expect(document.activeElement).toBe(menuTrigger);
  });

  it("does not move focus after a lock when no decision was presented", () => {
    const value = panelValue();
    const mount = mountReact(createElement(GamePanelHarness, { value }));
    mounted.push(mount);
    const menuTrigger = mount.container.querySelector<HTMLButtonElement>(".game-panel__menu-trigger")!;
    menuTrigger.focus();
    renderGamePanel(mount, locked(value));
    renderGamePanel(mount, value);
    expect(document.activeElement).toBe(menuTrigger);
  });
});
