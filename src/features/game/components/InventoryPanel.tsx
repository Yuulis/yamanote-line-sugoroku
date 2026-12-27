import { useCallback, useId, useMemo, useRef } from "react";
import type { ItemKind } from "../../../types/network";
import type { GoalCopy } from "../goalCopy";
import type { ItemSessionView } from "../itemSession";
import type { OpenRules } from "../rulesGuide";
import {
  ITEM_DESCRIPTIONS, ITEM_REPLACEMENT_NOTE, ITEM_SHORT_NAMES, itemEffect, itemHint, itemTiming, itemTone,
  itemUnavailableText,
} from "../itemPresentation";
import { ItemIcon } from "./ItemIcon";
import { ItemCard, ItemCardPopover } from "./ItemCard";
import { setTargetRef, type TurnMomentTargetRef } from "./TurnMomentHost";

const INVENTORY_SLOT_COUNT: number = 3;
export const ITEM_USE_LOCKED_LABEL: string = "演出中は使えません";

export interface InventoryPanelProps {
  view: ItemSessionView;
  openItemId: string | null;
  onOpenItemChange: (id: string | null) => void;
  onUse: (instanceId: string, kind: ItemKind, opener: HTMLElement) => void;
  /** A turn presentation is running: inspection stays available, use does not. */
  itemUseLocked?: boolean;
  /** The presented decision (not the raw session decision) hides the card; defaults to the view's decision. */
  decisionOpen?: boolean;
  /** Optional animation targets by slot index (empty slots included); measured only. */
  slotTargetRefs?: readonly (TurnMomentTargetRef | null | undefined)[];
  /** Optional animation target for an item no slot takes: the whole slot row. */
  headerTargetRef?: TurnMomentTargetRef;
  /** Shows the card's 詳しく action, which opens the rules at the items section. */
  onOpenRules?: OpenRules;
  /** Names the next stop in the 各停券 hint; without it the hint is left out. */
  stationName?: (stationId: string) => string;
  /** Words of the goal in play. */
  goalCopy?: GoalCopy;
}

interface InventoryItemPopoverProps {
  generatedId: string;
  openItemId: string | null;
  view: ItemSessionView;
  anchor: HTMLElement | null;
  lastKnownItem: { id: string; kind: ItemKind } | null;
  onUse: InventoryPanelProps["onUse"];
  itemUseLocked: boolean;
  decisionOpen: boolean;
  onClose: () => void;
  onOpenRules?: (cardButton: HTMLElement) => void;
  stationName?: InventoryPanelProps["stationName"];
  goalCopy?: GoalCopy;
}

function InventoryItemPopover({
  generatedId, openItemId, view, anchor, lastKnownItem, onUse, itemUseLocked, decisionOpen, onClose, onOpenRules, stationName, goalCopy,
}: InventoryItemPopoverProps): React.JSX.Element {
  const headingId: string = `item-card-heading-${generatedId}`;
  const instance = openItemId ? view.inventory.find((item) => item.id === openItemId) : undefined;
  // The last known kind keeps the card for the one render in which its item left the inventory, so the
  // popover sees a missing opener, closes itself and moves focus to the dice.
  const kind: ItemKind | undefined = instance?.kind
    ?? (openItemId && lastKnownItem?.id === openItemId ? lastKnownItem.kind : undefined);
  if (!openItemId || !kind) return <ItemCardPopover
    id={`item-card-${generatedId}`} open={false} anchor={null} labelledBy={headingId} onClose={onClose}
  >{() => null}</ItemCardPopover>;

  const usable = view.usableItems.find((candidate) => candidate.instanceId === openItemId);
  const action = kind === "delay-certificate" ? undefined : {
    label: itemUseLocked ? ITEM_USE_LOCKED_LABEL : usable?.selected ? "選択中・変更する" : "使う",
    disabled: itemUseLocked || usable?.usable !== true,
    onActivate: () => { if (anchor && !itemUseLocked) onUse(openItemId, kind, anchor); },
  };
  return <ItemCardPopover
    id={`item-card-${generatedId}`}
    open={!decisionOpen}
    anchor={anchor}
    labelledBy={headingId}
    onClose={onClose}
  >{(closeButton) => <ItemCard kind={kind} headingId={headingId} selected={usable?.selected ?? false}
    hint={itemHint(kind, view.hints, stationName, goalCopy)} unavailableReason={usable?.reason ?? null} goalCopy={goalCopy}
    replacesSelection={usable?.usable === true && !usable.selected && view.draft.items.length > 0} action={action} footer={closeButton}
    onOpenRules={onOpenRules} />}
  </ItemCardPopover>;
}

function withSentenceEnd(text: string): string {
  return text.endsWith("。") ? text : `${text}。`;
}

export function InventoryPanel({
  view, openItemId, onOpenItemChange, onUse, itemUseLocked = false, decisionOpen = view.decision !== null,
  slotTargetRefs, headerTargetRef, onOpenRules, stationName, goalCopy,
}: InventoryPanelProps): React.JSX.Element {
  const generatedId: string = useId();
  const headingId: string = `item-inventory-heading-${generatedId}`;
  const openerRefs = useRef(new Map<string, HTMLButtonElement>());
  const openItemIdRef = useRef<string | null>(openItemId);
  const closedItemIdRef = useRef<string | null>(null);
  const pressRef = useRef<string | null>(null);
  const lastOpenItemRef = useRef<{ id: string; kind: ItemKind } | null>(null);
  const headerRef = useCallback((element: HTMLOListElement | null): void => setTargetRef(headerTargetRef, element), [headerTargetRef]);
  const slotRefs = useMemo(() => Array.from({ length: INVENTORY_SLOT_COUNT }, (_, index) => {
    const target = slotTargetRefs?.[index];
    return target ? (element: HTMLLIElement | null): void => setTargetRef(target, element) : undefined;
  }), [slotTargetRefs]);
  openItemIdRef.current = openItemId;
  const openInstance = openItemId ? view.inventory.find((item) => item.id === openItemId) : undefined;
  if (openInstance) lastOpenItemRef.current = { id: openInstance.id, kind: openInstance.kind };

  const closeCard = (): void => {
    if (openItemId) {
      closedItemIdRef.current = openItemId;
      window.setTimeout(() => { if (closedItemIdRef.current === openItemId) closedItemIdRef.current = null; }, 0);
    }
    onOpenItemChange(null);
  };

  // The card and its button unmount, so the durable slot trigger is the opener. Focus moves there before the
  // card hides: neither the browser's popover focus return nor the card's own cleanup then has focus to move.
  const openItemRules = (cardButton: HTMLElement): void => {
    const trigger: HTMLButtonElement | undefined = openItemId ? openerRefs.current.get(openItemId) : undefined;
    const opener: HTMLElement = trigger?.isConnected ? trigger : cardButton;
    opener.focus({ preventScroll: true });
    onOpenRules?.("items", opener);
    closeCard();
  };

  return (
    <section className="item-inventory" aria-labelledby={headingId}>
      <h2 id={headingId} className="visually-hidden">アイテム（{INVENTORY_SLOT_COUNT}枠）</h2>
      <ol className="item-inventory__slots" ref={headerTargetRef ? headerRef : undefined}>
        {Array.from({ length: INVENTORY_SLOT_COUNT }, (_, index) => {
          const item = view.inventory[index];
          const slotRef = slotRefs[index];
          if (!item) {
            return <li key={`empty-${index}`} ref={slotRef} className="item-slot item-slot--empty">
              <span className="item-slot__empty">空き<span className="visually-hidden">枠</span></span>
            </li>;
          }

          const action = view.usableItems.find((candidate) => candidate.instanceId === item.id);
          const kind: ItemKind = item.kind;
          const description = ITEM_DESCRIPTIONS[kind];
          const passive: boolean = kind === "delay-certificate";
          const selected: boolean = action?.selected ?? false;
          const hint = itemHint(kind, view.hints, stationName, goalCopy);
          const reason: string | null = itemUnavailableText(kind, action?.reason, goalCopy);
          const replacement: boolean = !selected && action?.usable === true && view.draft.items.length > 0;
          const descriptions: string[] = [
            itemEffect(kind, goalCopy),
            itemTiming(kind),
            ...(hint ? [hint.text] : []),
            ...(reason ? [reason] : []),
            ...(replacement ? [ITEM_REPLACEMENT_NOTE] : []),
          ];
          const descriptionId: string = `item-description-${generatedId}-${index}`;
          const slotClass: string = `item-slot item-slot--${itemTone(kind)}${selected ? " item-slot--selected" : ""}${passive ? " item-slot--passive" : ""}${!action?.usable && !passive ? " item-slot--unavailable" : ""}`;

          return <li
            key={item.id}
            ref={slotRef}
            className={slotClass}
          >
            <h3 className="visually-hidden">{description.name}</h3>
            <button
              type="button"
              className="item-slot__button"
              aria-expanded={openItemId === item.id}
              aria-controls={`item-card-${generatedId}`}
              aria-describedby={descriptionId}
              ref={(element) => {
                if (element) openerRefs.current.set(item.id, element);
                else openerRefs.current.delete(item.id);
              }}
              onPointerDownCapture={() => {
                pressRef.current = openItemIdRef.current === item.id || closedItemIdRef.current === item.id ? item.id : null;
              }}
              onClick={(event) => {
                const reclick: boolean = event.detail > 0 && pressRef.current === item.id;
                pressRef.current = null;
                if (reclick || openItemIdRef.current === item.id) {
                  if (openItemIdRef.current === item.id) onOpenItemChange(null);
                  return;
                }
                onOpenItemChange(item.id);
              }}
            >
              <span className="item-slot__icon"><ItemIcon kind={kind} size={34} /></span>
              <span className="item-slot__short" aria-hidden="true">{ITEM_SHORT_NAMES[kind]}</span>
              <span className="visually-hidden">{description.name}{selected ? "（選択中）" : ""}の詳細</span>
            </button>
            <span id={descriptionId} className="visually-hidden">
              {descriptions.map(withSentenceEnd).join(" ")}
            </span>
          </li>;
        })}
      </ol>
      <InventoryItemPopover
        generatedId={generatedId} openItemId={openItemId} view={view}
        anchor={openItemId ? openerRefs.current.get(openItemId) ?? null : null}
        lastKnownItem={openItemId ? lastOpenItemRef.current : null}
        onUse={onUse}
        itemUseLocked={itemUseLocked}
        decisionOpen={decisionOpen}
        onClose={closeCard}
        onOpenRules={onOpenRules ? openItemRules : undefined}
        stationName={stationName}
        goalCopy={goalCopy}
      />
    </section>
  );
}
