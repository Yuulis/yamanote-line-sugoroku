import { ROUTE_RAIL_ARROW_X, ROUTE_RAIL_VIEW_BOX, type RouteRailModel } from "../routeRail";

const TRACK_Y = 13;
const TRACK_HEIGHT = 10;
/** The body overlaps the arrow head by a hairline, so no gap shows between them at fractional scales. */
const ARROW_PATH = `M${ROUTE_RAIL_ARROW_X - 2} 1 ${ROUTE_RAIL_VIEW_BOX.width} ${TRACK_Y} ${ROUTE_RAIL_ARROW_X - 2} 25z`;
const STOP_RADIUS = 5.5;
const STOP_SQUARE = 13;
const STOP_STROKE_WIDTH = 1.5;
const CURRENT_RADIUS = 9.5;
const CURRENT_STROKE_WIDTH = 7;

/** Decorative piece of route map; the station, line and direction are written beside it. */
export function RouteRail({ model, color }: { model: RouteRailModel | null; color: string | null }): React.JSX.Element {
  const lineColor: string = color ?? "var(--color-text-muted)";
  return (
    // The box is always there, so what follows it never moves when no rail can be drawn.
    <div className="route-rail" aria-hidden="true">
      {model && <svg viewBox={`0 0 ${ROUTE_RAIL_VIEW_BOX.width} ${ROUTE_RAIL_VIEW_BOX.height}`} focusable="false">
        {model.lineTo > model.lineFrom && <rect x={model.lineFrom} y={TRACK_Y - TRACK_HEIGHT / 2}
          width={model.lineTo - model.lineFrom} height={TRACK_HEIGHT} fill={lineColor} />}
        {model.arrow && <path d={ARROW_PATH} fill={lineColor} />}
        {model.stops.map((stop) => {
          const size: number = stop.current ? CURRENT_RADIUS * 2 : STOP_SQUARE;
          const paint = {
            className: stop.current ? "route-rail__current" : "route-rail__stop",
            strokeWidth: stop.current ? CURRENT_STROKE_WIDTH : STOP_STROKE_WIDTH,
          };
          return stop.end
            ? <rect key={stop.x} {...paint} x={stop.x - size / 2} y={TRACK_Y - size / 2} width={size} height={size} rx={1} />
            : <circle key={stop.x} {...paint} cx={stop.x} cy={TRACK_Y} r={stop.current ? CURRENT_RADIUS : STOP_RADIUS} />;
        })}
      </svg>}
    </div>
  );
}
