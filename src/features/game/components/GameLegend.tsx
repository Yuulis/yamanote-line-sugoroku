import { type CSSProperties, memo, useRef, useState } from "react";
import { ChevronIcon } from "./ChevronIcon";
import { defaultLegendExpanded } from "./legendCollapse";

export interface LegendLine {
  id: string;
  name: string;
  color: string;
  operatorId: string;
  serviceIds: readonly string[];
}

interface GameLegendProps {
  lines: readonly LegendLine[];
  /** Colour of the completed segments; absent when each line of the goal keeps its own. */
  targetColor: string | undefined;
  /** The lines of the goal: always on the map, so they have no checkbox. */
  lockedGroupIds?: ReadonlySet<string>;
  selectedGroupIds?: ReadonlySet<string> | null;
  onToggleGroup?: (groupId: string, checked: boolean) => void;
  onSetOperator?: (operatorId: string, checked: boolean) => void;
  onShowAll?: () => void;
}

const LEGEND_LIST_ID = "game-legend";
const NO_GROUP_IDS: ReadonlySet<string> = new Set();
const GROUP_LIST_ID = "game-legend-groups";

function noop(): void {}

function LockIcon(): React.JSX.Element {
  return (
    <svg className="game-panel__legend-lock" width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2M3.5 7h9v6.5h-9z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Which lines the map draws, and what its marks mean. Memoised: its 100+ rows re-render only when its props change. */
export const GameLegend = memo(function GameLegend({
  lines,
  targetColor,
  lockedGroupIds = NO_GROUP_IDS,
  selectedGroupIds = null,
  onToggleGroup = noop,
  onSetOperator = noop,
  onShowAll = noop,
}: GameLegendProps) {
  const [expanded, setExpanded] = useState(() => defaultLegendExpanded(lines.length));
  const toggleRef = useRef<HTMLButtonElement>(null);
  const style = { "--completed-line-color": targetColor } as CSSProperties;
  const isShown = (line: LegendLine): boolean =>
    lockedGroupIds.has(line.id) || selectedGroupIds === null || selectedGroupIds.has(line.id);
  const groupsByOperator = new Map<string, LegendLine[]>();
  for (const line of lines) {
    const groups = groupsByOperator.get(line.operatorId) ?? [];
    groups.push(line);
    groupsByOperator.set(line.operatorId, groups);
  }
  const shownCount = lines.filter(isShown).length;

  return (
    <section className="game-panel__legend-section" aria-label="路線の表示設定">
      {lines.length > 0 && (
        <>
          <button
            ref={toggleRef}
            type="button"
            className="game-panel__legend-toggle menu-row"
            aria-expanded={expanded}
            aria-controls={GROUP_LIST_ID}
            onClick={() => setExpanded((value) => !value)}
          >
            <span className="menu-row__label">地図に出す路線</span>
            <span className="menu-row__value">{shownCount} / {lines.length}</span>
            <ChevronIcon />
          </button>
          <div id={GROUP_LIST_ID} className="game-panel__legend-groups" hidden={!expanded}>
            {shownCount < lines.length && <button type="button" className="game-panel__legend-reset" onClick={() => {
              onShowAll();
              // The button goes away with the last hidden line.
              toggleRef.current?.focus({ preventScroll: true });
            }}>すべて表示</button>}
            {[...groupsByOperator].map(([operatorId, operatorLines]) => {
              const selectedCount = operatorLines.filter(isShown).length;
              const allSelected = selectedCount === operatorLines.length;
              const mixed = selectedCount > 0 && !allSelected;
              return (
                <div className="game-panel__legend-operator" key={operatorId}>
                  <label className="game-panel__legend-select-all">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      disabled={operatorLines.every((line) => lockedGroupIds.has(line.id))}
                      aria-checked={mixed ? "mixed" : allSelected}
                      aria-label={`${operatorId}の路線をすべて表示`}
                      ref={(input) => {
                        if (input) input.indeterminate = mixed;
                      }}
                      onChange={(event) => onSetOperator(operatorId, event.currentTarget.checked)}
                    />
                  </label>
                  <details>
                    <summary>
                      <span className="menu-row__label">{operatorId}</span>
                      <span className="menu-row__value">{operatorLines.length}路線</span>
                      <ChevronIcon />
                    </summary>
                    <ul>
                      {operatorLines.map((line) => {
                        const swatch = <span className="legend-swatch legend-swatch--service" style={{ background: line.color }} aria-hidden="true" />;
                        return (
                          <li key={line.id}>
                            {lockedGroupIds.has(line.id) ? (
                              <span className="game-panel__legend-locked">
                                <LockIcon />{swatch}<span className="menu-row__label">{line.name}</span>
                                <span className="menu-row__value">常に表示</span>
                              </span>
                            ) : (
                              <label>
                                <input
                                  type="checkbox"
                                  checked={isShown(line)}
                                  aria-label={`${line.name}を表示`}
                                  onChange={(event) => onToggleGroup(line.id, event.currentTarget.checked)}
                                />
                                {swatch}{line.name}
                              </label>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                </div>
              );
            })}
          </div>
        </>
      )}
      <ul id={LEGEND_LIST_ID} className="game-panel__legend" style={style} aria-label="凡例">
        <li><span className="legend-swatch legend-swatch--completed" aria-hidden="true" />踏破済み</li>
        <li><span className="legend-swatch legend-swatch--pending" aria-hidden="true" />未踏破</li>
        <li><span className="legend-swatch legend-swatch--current" aria-hidden="true" />現在地</li>
      </ul>
    </section>
  );
});
