import type { CSSProperties, RefCallback } from "react";
import type { LineBadgeModel } from "../lineBadge";
import { linePlateTextColor, splitLineName, textWidthUnits } from "../hudText";
import { PhraseText } from "./PhraseText";

export interface HudStripProps {
  readonly ride: string;
  readonly direction: string;
  readonly lineBadge: LineBadgeModel;
  readonly rideRef: RefCallback<HTMLElement>;
  readonly directionRef: RefCallback<HTMLElement>;
}

/** Line-coloured head of the panel: line code, line name and direction, like a route map's title bar. */
export function HudStrip({ ride, direction, lineBadge, rideRef, directionRef }: HudStripProps): React.JSX.Element {
  const { name, detail } = splitLineName(ride);
  const style = {
    "--strip-color": lineBadge.color ?? "var(--color-ink)",
    "--strip-text": lineBadge.color === null ? "var(--color-surface)" : lineBadge.textColor ?? "var(--color-surface)",
    "--strip-name-units": textWidthUnits(name),
    "--strip-direction-units": textWidthUnits(direction),
  } as CSSProperties;
  return (
    <div className="hud-strip" style={style}>
      {lineBadge.code !== null && <span className="hud-strip__code" aria-hidden="true"
        style={{ color: linePlateTextColor(lineBadge.color) }}>{lineBadge.code}</span>}
      <dl className="hud-strip__facts">
        <dt className="visually-hidden">乗車中</dt>
        <dd className="hud-strip__name" data-stat="ride" title={ride} ref={rideRef}>
          <PhraseText text={name} />{detail && <span className="visually-hidden">{ride.slice(name.length)}</span>}
        </dd>
        {detail && <dd className="hud-strip__detail" aria-hidden="true">{detail}</dd>}
        <dt className="visually-hidden">進行方向</dt>
        <dd className="hud-strip__direction" title={direction}>
          <span data-stat="direction" ref={directionRef}><PhraseText text={direction} /></span>
          <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
            <path d="M4 12h15M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </dd>
      </dl>
    </div>
  );
}
