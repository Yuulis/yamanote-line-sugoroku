import { useEffect, useId, useRef, useState } from "react";
import type { ItemPolicy } from "../../../types/network";
import type { EffectChipModel } from "../hudPresentation";
import { itemTone } from "../itemPresentation";
import { ItemCard, ItemCardPopover } from "./ItemCard";
import { ItemIcon } from "./ItemIcon";
import { LineBadge } from "./LineBadge";

export interface EffectChipsProps {
  models: readonly EffectChipModel[];
  /** When given, card numbers use this policy's turn counts instead of the production defaults. */
  policy?: ItemPolicy;
  /** A turn decision closes an already-open card and prevents it from reopening when the decision ends. */
  decisionOpen?: boolean;
}

export function EffectChips({ models, policy, decisionOpen = false }: EffectChipsProps): React.JSX.Element | null {
  const generatedId: string = useId();
  // State follows the chip's identity key, never its position.
  const [openKey, setOpenKey] = useState<string | null>(null);
  const chipRefs = useRef(new Map<string, HTMLButtonElement>());
  const pointerDownRef = useRef<boolean>(false);
  const openKeyRef = useRef<string | null>(openKey);
  const closedKeyRef = useRef<string | null>(null);
  const pressRef = useRef<string | null>(null);
  const lastOpenModelRef = useRef<EffectChipModel | null>(null);
  openKeyRef.current = openKey;

  const openModel: EffectChipModel | null = openKey === null ? null
    : models.find((model) => model.key === openKey) ?? (lastOpenModelRef.current?.key === openKey ? lastOpenModelRef.current : null);
  if (openKey !== null) {
    const live: EffectChipModel | undefined = models.find((model) => model.key === openKey);
    if (live) lastOpenModelRef.current = live;
  }

  const closeCard = (): void => {
    if (openKey !== null) {
      const closing: string = openKey;
      closedKeyRef.current = closing;
      window.setTimeout(() => { if (closedKeyRef.current === closing) closedKeyRef.current = null; }, 0);
    }
    setOpenKey(null);
  };

  useEffect(() => {
    if (decisionOpen) setOpenKey(null);
  }, [decisionOpen]);

  if (models.length === 0) return null;
  const cardHeadingId: string = `effect-chip-card-heading-${generatedId}`;
  const cardId: string = `effect-chip-card-${generatedId}`;
  return (
    <>
      {/* tabIndex -1: Firefox makes an overflowing scroller a tab stop even with focusable children;
          each chip is its own stop and scrolls itself into view on keyboard focus. */}
      <div className="effect-chips" aria-label="続いている効果" tabIndex={-1}>
        {models.map((model) => <button
          type="button"
          className={`effect-chip effect-chip--${itemTone(model.kind)}`}
          key={model.key}
          aria-haspopup="dialog"
          aria-expanded={openKey === model.key}
          aria-controls={cardId}
          ref={(element: HTMLButtonElement | null) => {
            if (element) chipRefs.current.set(model.key, element);
            else chipRefs.current.delete(model.key);
          }}
          onPointerDownCapture={() => {
            pointerDownRef.current = true;
            pressRef.current = openKeyRef.current === model.key || closedKeyRef.current === model.key ? model.key : null;
          }}
          onFocus={(event: React.FocusEvent<HTMLButtonElement>) => {
            // Keyboard focus reveals a chip the row clips (browsers leave a partly visible one where it is).
            // Never on pointer focus: scrolling under the pointer would swallow the click.
            if (!pointerDownRef.current) event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" });
            pointerDownRef.current = false;
          }}
          onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
            pointerDownRef.current = false;
            // The card's light dismissal already closed it on pointer down; that press must not reopen it.
            const reclick: boolean = event.detail > 0 && pressRef.current === model.key;
            pressRef.current = null;
            if (reclick || openKeyRef.current === model.key) {
              if (openKeyRef.current === model.key) setOpenKey(null);
              return;
            }
            setOpenKey(model.key);
          }}
        >
          <span className="effect-chip__icon"><ItemIcon kind={model.kind} size={26} /></span>
          <span className="effect-chip__label" aria-hidden="true">{model.label}</span>
          {model.lineBadge && <LineBadge model={model.lineBadge} size="sm" showName={false} />}
          {model.countdown && <span className="effect-chip__countdown" aria-hidden="true">{model.countdown}</span>}
          <span className="visually-hidden">{model.text}</span>
        </button>)}
      </div>
      <ItemCardPopover
        id={cardId}
        open={openModel !== null && !decisionOpen}
        anchor={openKey === null ? null : chipRefs.current.get(openKey) ?? null}
        labelledBy={cardHeadingId}
        onClose={closeCard}
      >{(closeButton) => openModel && <ItemCard
        kind={openModel.kind} headingId={cardHeadingId} policy={policy} statusLine={openModel.statusLine}
        footer={closeButton} />}
      </ItemCardPopover>
    </>
  );
}
