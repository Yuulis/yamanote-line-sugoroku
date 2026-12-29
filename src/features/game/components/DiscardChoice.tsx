import { useId, useLayoutEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { ITEM_DESCRIPTIONS } from "../itemPresentation";
import type { GoalCopy } from "../goalCopy";
import type { ItemSessionView } from "../itemSession";
import { ItemCard } from "./ItemCard";

export interface DiscardChoiceProps {
  announcement?: string;
  /** The time left to decide, in a game with others. */
  timeLimit?: ReactNode;
  decision: Extract<NonNullable<ItemSessionView["decision"]>, { kind: "discard" }>;
  onDiscard: (instanceId: string) => void;
  goalCopy?: GoalCopy;
}

export function DiscardChoice({ decision, onDiscard, announcement, timeLimit, goalCopy }: DiscardChoiceProps): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const radioGroupName = `${baseId}-discard-choice`;
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);

  const releasedRef = useRef<boolean>(false);

  const showDialog = (): void => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    headingRef.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    releasedRef.current = false;
    showDialog();
    return () => {
      releasedRef.current = true;
      dialog?.close();
    };
  }, []);

  const preventClose = (event: SyntheticEvent) => event.preventDefault();
  // The choice is mandatory. Browsers may force a close request past a prevented `cancel`
  // (Chromium does on a quick second Escape without user activation), so reopen while mounted.
  const reopenUnlessReleased = (): void => {
    if (releasedRef.current) return;
    showDialog();
  };
  const candidateItems = decision.candidates;
  const selectedCandidate = candidateItems.find((item) => item.id === selectedInstanceId) ?? null;

  return (
    <dialog ref={dialogRef} className="dialog item-dialog item-discard" aria-labelledby={titleId} onCancel={preventClose} onClose={reopenUnlessReleased}>
      <div className="dialog__body">
        {announcement !== undefined && <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>}
        {timeLimit}
        <h2 id={titleId} ref={headingRef} className="dialog__title" tabIndex={-1}>捨てるアイテムを選ぶ</h2>
        <p className="item-dialog__hint">持ち物がいっぱいです。1つ選んで捨てます。</p>
        <ul className="item-discard__list" role="radiogroup" aria-labelledby={titleId}>
          {candidateItems.map((item, index) => {
            const headingId = `${baseId}-card-${index}`;
            return <li key={item.id} className="item-discard__item">
              <ItemCard kind={item.kind} headingId={headingId} selected={selectedCandidate?.id === item.id}
                isNew={item.id === decision.newItemInstanceId} goalCopy={goalCopy}
                footer={<input type="radio" className="item-discard__radio" name={radioGroupName} value={item.id}
                  aria-labelledby={headingId} checked={selectedCandidate?.id === item.id}
                  onChange={() => setSelectedInstanceId(item.id)} />} />
            </li>;
          })}
        </ul>
        <div className="item-discard__footer">
          <p className="item-dialog__hint">「捨てる」を押すとターンが確定します。</p>
          <button type="button" className="button-primary item-discard__confirm" disabled={selectedCandidate === null}
            onClick={() => { if (selectedCandidate) onDiscard(selectedCandidate.id); }}>
            {selectedCandidate ? `${ITEM_DESCRIPTIONS[selectedCandidate.kind].name}を捨てる` : "捨てる"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
