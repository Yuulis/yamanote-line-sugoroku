import { useId } from "react";
import type { TurnResultChip, TurnResultModel } from "../turnResultCard";
import { ItemIcon } from "./ItemIcon";
import { PhraseText } from "./PhraseText";

function TurnResultCompactParts({ model }: { model: TurnResultModel }): React.JSX.Element {
  return <>
    <span className="visually-hidden">{model.heading}：</span>
    <span className="turn-result__compact-face">{model.compact.faceText} → </span>
    <span className="turn-result__compact-station">{model.compact.stationText}</span>
    {model.compact.segmentsText !== null &&
      <span className="turn-result__compact-segments"> {model.compact.segmentsText}</span>}
  </>;
}

/** 「前のターン」 above the compact panel; it opens the log. */
export function TurnResultPill({ model, logRegionId, expanded, onActivate }: {
  model: TurnResultModel | null;
  logRegionId: string;
  expanded: boolean;
  onActivate: (opener: HTMLButtonElement) => void;
}): React.JSX.Element | null {
  if (!model) return null;
  return <button type="button" className="turn-result__pill"
    aria-controls={logRegionId} aria-expanded={expanded}
    aria-label={`${model.compact.accessibleName}。ターンのログを開く`}
    onClick={(event) => onActivate(event.currentTarget)}>
    <TurnResultCompactParts model={model} />
  </button>;
}

function TurnResultChipView({ chip }: { chip: TurnResultChip }): React.JSX.Element {
  return (
    <span className="turn-result__chip" title={chip.text}>
      {(chip.kind === "pickup" || chip.kind === "effect") && <ItemIcon kind={chip.itemKind} size={18} />}
      <span className="turn-result__chip-label" aria-hidden="true"><PhraseText text={chip.label} /></span>
      <span className="visually-hidden">{chip.text}</span>
    </span>
  );
}

const HISTORY_CHIP_KINDS: ReadonlySet<TurnResultChip["kind"]> = new Set(["segments", "transfer"]);

/** 「前のターン」 row of the desktop panel: face, arrival and what the turn gained; item outcomes get their icons. */
export function TurnResultCard({ model }: { model: TurnResultModel | null }): React.JSX.Element | null {
  const headingId: string = useId();
  if (!model) return null;
  const historyLabels: string = model.chips.filter((chip) => HISTORY_CHIP_KINDS.has(chip.kind)).map((chip) => chip.label).join("・");
  const itemChips: readonly TurnResultChip[] = model.chips.filter((chip) => !HISTORY_CHIP_KINDS.has(chip.kind));
  return (
    <section className="turn-result" aria-labelledby={headingId}>
      <h2 className="turn-result__heading" id={headingId}>
        {model.headingLabel}<span className="visually-hidden">{model.heading.slice(model.headingLabel.length)}</span>
      </h2>
      <p className="turn-result__move">
        <PhraseText text={`${model.compact.faceText} → ${model.arrivalStation}${historyLabels ? `（${historyLabels}）` : ""}`} />
        <span className="visually-hidden">。{model.ride.text}</span>
      </p>
      {itemChips.length > 0 && <div className="turn-result__chips">
        {itemChips.map((chip: TurnResultChip) => <TurnResultChipView key={chip.key} chip={chip} />)}
      </div>}
    </section>
  );
}
