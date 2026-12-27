import { useMemo } from "react";
import type { RailwayNetwork } from "../game/engine";
import { LineBadge } from "../game/components/LineBadge";
import type { PresentationResolver } from "../game/presentationResolver";
import { type CoverageCount, coveragePercentText, deriveCoverage } from "./coverage";

export interface CoverageSectionProps {
  readonly segmentIds: readonly string[];
  readonly network: RailwayNetwork;
  readonly presentation: PresentationResolver;
}

function countText({ covered, total }: CoverageCount): string {
  return `${covered.toLocaleString("ja-JP")}/${total.toLocaleString("ja-JP")}`;
}

/** Decorative: the count beside it says the same. */
function Meter({ count }: { count: CoverageCount }): React.JSX.Element {
  const width = count.total === 0 ? 0 : (count.covered / count.total) * 100;
  return <span className="coverage__meter" aria-hidden="true"><span style={{ width: `${width}%` }} /></span>;
}

function isComplete({ covered, total }: CoverageCount): boolean {
  return total > 0 && covered === total;
}

/** Share of the network ridden over all cleared games: total, then each operator with its lines folded away. */
export function CoverageSection({ segmentIds, network, presentation }: CoverageSectionProps): React.JSX.Element {
  const coverage = useMemo(() => deriveCoverage(segmentIds, network, presentation), [segmentIds, network, presentation]);
  return (
    <section className="records-screen__section" aria-labelledby="records-coverage">
      <h2 id="records-coverage">制覇率</h2>
      <div className="coverage__total">
        <strong>{coveragePercentText(coverage)}</strong>
        <span>{countText(coverage)}区間</span>
        <Meter count={coverage} />
      </div>
      <ul className="coverage__operators">
        {coverage.operators.map((operator) => (
          <li key={operator.name}>
            <details>
              <summary className="coverage__row">
                <span className="coverage__name">{operator.name}</span>
                <span className="coverage__count">{countText(operator)}</span>
                <Meter count={operator} />
              </summary>
              <ul className="coverage__lines">
                {operator.lines.map((line) => (
                  <li key={line.id} className="coverage__row">
                    <LineBadge model={line.badge} size="sm" />
                    <span className="coverage__count">
                      {isComplete(line) && <span className="coverage__complete">踏破</span>}
                      {countText(line)}
                    </span>
                    <Meter count={line} />
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
