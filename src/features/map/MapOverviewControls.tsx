import type { LineBadgeModel } from "../game/lineBadge";
import { LineBadge } from "../game/components/LineBadge";

const ICON_PATHS = {
  all: "M7 3H3v4M13 3h4v4M7 17H3v-4M13 17h4v-4",
  target: "M10 3.5c3.6 0 5.5 2.6 5.5 6.5s-1.9 6.5-5.5 6.5S4.5 13.9 4.5 10 6.4 3.5 10 3.5Z",
  location: "M10 5.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9ZM10 2v3.5M10 14.5V18M2 10h3.5M14.5 10H18",
} as const;

/** Names the target button when the line has no presentation data. */
const TARGET_FALLBACK_LABEL = "目標路線";

function ControlIcon({ kind }: { kind: keyof typeof ICON_PATHS }): React.JSX.Element {
  return (
    <svg className="map-overview__icon" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d={ICON_PATHS[kind]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      {kind === "location" && <circle cx="10" cy="10" r="1.8" fill="currentColor" />}
    </svg>
  );
}

export interface MapOverviewControlsProps {
  readonly disabled: boolean;
  readonly locationDisabled: boolean;
  /** The line the player has to cover. */
  readonly target: LineBadgeModel | null;
  readonly onShowAll: () => void;
  readonly onShowTarget: () => void;
  readonly onShowLocation: () => void;
}

/** What the map shows: every line, the target line, or the current position. Sits under the zoom buttons. */
export function MapOverviewControls({
  disabled, locationDisabled, target, onShowAll, onShowTarget, onShowLocation,
}: MapOverviewControlsProps): React.JSX.Element {
  return (
    <div className="map-overview" role="group" aria-label="地図表示範囲">
      <button type="button" disabled={disabled} onClick={onShowAll}>
        <ControlIcon kind="all" /><span className="map-overview__label">全体</span>
      </button>
      <button type="button" disabled={disabled} onClick={onShowTarget}>
        {target?.code ? <LineBadge size="sm" showName={false} model={target} /> : <ControlIcon kind="target" />}
        <span className="map-overview__label">{target?.name ?? TARGET_FALLBACK_LABEL}</span>
      </button>
      <button type="button" disabled={locationDisabled} onClick={onShowLocation}>
        <ControlIcon kind="location" /><span className="map-overview__label">現在地</span>
      </button>
    </div>
  );
}
