import type { Direction } from "../../types/network";
import { courseStopIndex, serviceCourse, type RailwayNetwork } from "./engine";

/** Drawing box of the rail; the component scales it to its container. */
export const ROUTE_RAIL_VIEW_BOX = { width: 292, height: 26 } as const;
/** Slot 0 is the stop behind, slot 1 the current station, slots 2 to 4 the stops ahead. */
export const ROUTE_RAIL_SLOT_X: readonly number[] = [18, 76, 134, 192, 250];
export const ROUTE_RAIL_CURRENT_SLOT = 1;
/** Where the line body meets the arrow head. */
export const ROUTE_RAIL_ARROW_X = 276;

export interface RouteRailStop {
  readonly x: number;
  readonly current: boolean;
  /** A service end: drawn as a square, and the line stops there. */
  readonly end: boolean;
}

export interface RouteRailModel {
  readonly lineFrom: number;
  readonly lineTo: number;
  /** The line runs on past the last drawn stop. */
  readonly arrow: boolean;
  readonly stops: readonly RouteRailStop[];
}

export interface RouteRailInput {
  readonly serviceId: string;
  readonly stationId: string;
  /** The station before it on the ride, for a train that calls there twice. */
  readonly previousStationId?: string | undefined;
  readonly direction: Direction;
}

/**
 * The published ride as a short piece of route map: one stop behind, the current station and up to three ahead, always
 * travelling to the right. Null when the station is not on the service (a ticket ride whose line is not published yet),
 * so the rail never shows a position it does not know.
 */
export function deriveRouteRail(input: RouteRailInput, network: RailwayNetwork): RouteRailModel | null {
  const service = network.servicesById.get(input.serviceId);
  if (!service) return null;
  const course = serviceCourse(service, input.direction);
  if (!course) return null;
  const position = courseStopIndex(course, input.stationId, input.previousStationId);
  if (position < 0) return null;

  const exists = (index: number): boolean => service.circular === true || (index >= 0 && index < course.stationIds.length);
  const slots = ROUTE_RAIL_SLOT_X.map((x, slot) => {
    const index = position + slot - ROUTE_RAIL_CURRENT_SLOT;
    return { x, current: slot === ROUTE_RAIL_CURRENT_SLOT, index };
  });
  const stops = slots.filter((slot) => exists(slot.index)).map((slot): RouteRailStop => ({
    x: slot.x,
    current: slot.current,
    end: !exists(slot.index - 1) || !exists(slot.index + 1),
  }));

  const first = stops[0]!;
  const last = stops[stops.length - 1]!;
  const lastSlotIndex = slots[slots.length - 1]!.index;
  const arrow = exists(lastSlotIndex) && exists(lastSlotIndex + 1);
  const firstSlotIndex = slots[0]!.index;
  const runsOnBehind = exists(firstSlotIndex) && exists(firstSlotIndex - 1);
  return {
    lineFrom: runsOnBehind ? 0 : first.x,
    lineTo: arrow ? ROUTE_RAIL_ARROW_X : last.x,
    arrow,
    stops,
  };
}
