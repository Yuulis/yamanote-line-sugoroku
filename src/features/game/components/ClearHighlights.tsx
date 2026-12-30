import type { RailwayNetwork } from "../engine";
import type { ClearHighlights as ClearHighlightsModel } from "../clearResult";
import { buildClearHighlightRows, type ClearHighlightRow } from "../clearHighlightsPresentation";
import type { PresentationResolver } from "../presentationResolver";
import { ItemIcon } from "./ItemIcon";
import { LineBadge } from "./LineBadge";
import { PhraseText } from "./PhraseText";

interface ClearHighlightsProps {
  highlights: ClearHighlightsModel;
  network: RailwayNetwork;
  presentation: PresentationResolver;
  startStationId: string;
  /** Null when the goal has no single line to leave out. */
  targetServiceId: string | null;
}

function HighlightValue({ row }: { row: ClearHighlightRow }): React.JSX.Element {
  return (
    <dd>
      {row.line && <><LineBadge model={row.line} />{" "}</>}
      {row.figure && <strong className="clear-screen__highlight-figure"><PhraseText text={row.figure} /></strong>}
      {row.detail && <span className="clear-screen__highlight-detail"><PhraseText text={row.detail} /></span>}
      {row.items.map(({ kind, text }) => (
        <span key={kind} className="clear-screen__highlight-item"><ItemIcon kind={kind} size={24} />{text}</span>
      ))}
    </dd>
  );
}

/** On-screen highlights of the run (never part of the share text). Rows are a description list, not list items. */
export function ClearHighlights({ highlights, network, presentation, startStationId, targetServiceId }: ClearHighlightsProps) {
  const rows = buildClearHighlightRows(highlights, { network, presentation, startStationId, targetServiceId });
  return (
    <section className="clear-screen__highlights" aria-labelledby="clear-highlights-title">
      <h2 id="clear-highlights-title" className="clear-screen__subtitle">ハイライト</h2>
      <dl className="clear-screen__highlight-list">
        {rows.map((row) => (
          <div key={row.key} className="clear-screen__highlight-row" data-highlight={row.key}>
            <dt>{row.label}</dt>
            <HighlightValue row={row} />
          </div>
        ))}
      </dl>
    </section>
  );
}
