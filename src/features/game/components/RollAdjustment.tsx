import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ItemRollDecision, RollAdjustDelta } from "../../../types/network";
import type { ItemSessionView } from "../itemSession";
import { adjustedPips } from "../itemPresentation";
import type { AdjustmentLanding } from "../mapGuidance";
import { DiceFaceIcon } from "./DiceFaceIcon";
import { PhraseText } from "./PhraseText";

export interface RollAdjustmentProps {
  announcement?: string;
  /** The time left to decide, in a game with others. */
  timeLimit?: ReactNode;
  decision: Extract<NonNullable<ItemSessionView["decision"]>, { kind: "adjust" }>;
  /** Exact landing of each legal choice, matched to the radios by `delta`; a missing entry omits the station. */
  landings?: readonly AdjustmentLanding[];
  onContinue: (decision: ItemRollDecision | null) => void;
  /**
   * The shared presentation skip. The panel's 「演出をスキップ」 is inert while this decision is open,
   * so the dialog offers the same action. It ends the presentation only: the chosen radio stays and Continue is still required.
   */
  onSkip?: () => void;
  /** Whether a presentation is still running; otherwise the Skip button stays focusable but `aria-disabled`. */
  canSkip?: boolean;
}

type AdjustmentChoice = RollAdjustDelta | 0;
type RollChoice = AdjustmentChoice | "reroll";

const SINGLE_ROW_MAX_CHOICES = 4;

function deltaLabel(delta: AdjustmentChoice): string {
  if (delta === 0) return "そのまま";
  return `${delta < 0 ? "−" : "+"}${Math.abs(delta)}`;
}

interface DialogWording { readonly title: string; readonly legend: string; readonly ticketHint: string }

function dialogWording(canAdjust: boolean, canReroll: boolean): DialogWording {
  if (!canReroll) return { title: "出目を調整しますか？", legend: "進むマス数を選ぶ", ticketHint: "選んだ数字の出目調整券を1枚使います。" };
  const rerollHint = "振り直すと、2回目の出目で必ず進みます。";
  return canAdjust
    ? { title: "出目を変えますか？", legend: "出目の変え方を選ぶ", ticketHint: `使う券は1枚だけです。${rerollHint}` }
    : { title: "振り直しますか？", legend: "振り直すかどうかを選ぶ", ticketHint: rerollHint };
}

export function RollAdjustment({ decision, onContinue, announcement, timeLimit, onSkip, canSkip = false, landings = [] }: RollAdjustmentProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const groupId = useId();
  const rollId = useId();
  const [choice, setChoice] = useState<RollChoice>(0);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.show();
    headingRef.current?.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented || !dialog.open) return;
      if (document.querySelector("dialog:modal")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onContinue(null);
    };
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [onContinue]);

  const { rerollInstanceId } = decision;
  const wording = dialogWording(decision.choices.length > 0, rerollInstanceId !== undefined);
  const continueTurn = (nextChoice: RollChoice): void => {
    if (nextChoice === 0) {
      onContinue(null);
      return;
    }
    if (nextChoice === "reroll") {
      if (rerollInstanceId !== undefined) onContinue({ instanceId: rerollInstanceId, reroll: true });
      return;
    }
    const selected = decision.choices.find((candidate) => candidate.delta === nextChoice);
    if (!selected) return;
    onContinue({ instanceId: selected.instanceId, delta: selected.delta });
  };
  const choices: AdjustmentChoice[] = [
    ...decision.choices.filter(({ delta }) => delta < 0).map(({ delta }) => delta),
    0,
    ...decision.choices.filter(({ delta }) => delta > 0).map(({ delta }) => delta),
  ];
  // Five or more choices take two rows of tiles: 「そのまま」 (above 「振り直す」) beside the minus row and the plus row.
  const twoRows = choices.length + (rerollInstanceId === undefined ? 0 : 1) > SINGLE_ROW_MAX_CHOICES;

  return (
    <dialog ref={dialogRef} className="dialog item-dialog item-adjustment" aria-labelledby={titleId}>
      <div className="dialog__body">
        {announcement !== undefined && <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>}
        {timeLimit}
        <div className="item-adjustment__header">
          <DiceFaceIcon face={decision.rawRoll} size={34} />
          <h2 id={titleId} aria-describedby={rollId} ref={headingRef} className="dialog__title" tabIndex={-1}>{wording.title}</h2>
          <p id={rollId} className="item-adjustment__roll">出目：<strong>{decision.rawRoll}</strong></p>
        </div>
        <fieldset className={`item-adjustment__choices${twoRows ? " item-adjustment__choices--two-rows" : ""}${rerollInstanceId === undefined ? "" : " item-adjustment__choices--reroll"}`}>
          <legend className="visually-hidden">{wording.legend}</legend>
          {choices.map((delta) => {
            const pips = adjustedPips(decision.rawRoll, delta);
            const landing = landings.find((candidate) => candidate.delta === delta);
            const steps = landing?.travelledSteps ?? pips;
            const label = deltaLabel(delta);
            return <label className="item-choice item-adjustment__choice" data-sign={Math.sign(delta)} key={delta}>
              <input
                type="radio"
                name={groupId}
                value={delta}
                aria-label={`${label}：出目 ${pips}、${steps}マス進む${landing ? ` → ${landing.stationName}` : ""}`}
                checked={choice === delta}
                onChange={() => setChoice(delta)}
              />
              <strong className="item-adjustment__delta">{label}</strong>
              <span className="item-adjustment__station">{landing && <PhraseText text={landing.stationName} />}</span>
              <span className="item-adjustment__steps">{steps}マス</span>
            </label>;
          })}
          {rerollInstanceId !== undefined && <label className="item-choice item-adjustment__choice" data-sign="reroll">
            <input type="radio" name={groupId} value="reroll" aria-label="振り直す：サイコロをもう一度振る"
              checked={choice === "reroll"} onChange={() => setChoice("reroll")} />
            <strong className="item-adjustment__delta">振り直す</strong>
            <span className="item-adjustment__station"><PhraseText text="もう一度振る" /></span>
          </label>}
        </fieldset>
        <div className="item-adjustment__notes">
          <p className="item-dialog__hint item-adjustment__ticket-hint"><PhraseText text={wording.ticketHint} /></p>
          <p className="item-dialog__hint item-adjustment__caution"><PhraseText text="出目を見た後はターンを取り消せません。" /></p>
          <p className="item-dialog__hint item-adjustment__escape-hint"><PhraseText text="Escapeキーでも「そのまま」で続けます。" /></p>
        </div>
        <div className="dialog__actions item-adjustment__actions">
          <div className="item-adjustment__primary-actions">
            <button type="button" className="button-primary" onClick={() => continueTurn(choice)}>
              {choice === "reroll" ? "振り直す" : choice === 0 ? "そのまま続ける" : `出目${adjustedPips(decision.rawRoll, choice)}で続ける`}
            </button>
          </div>
          {onSkip && <div className="item-adjustment__secondary-actions">
            <button type="button" aria-disabled={!canSkip} onClick={() => { if (canSkip) onSkip(); }}><PhraseText text="演出をスキップ" /></button>
          </div>}
        </div>
      </div>
    </dialog>
  );
}
