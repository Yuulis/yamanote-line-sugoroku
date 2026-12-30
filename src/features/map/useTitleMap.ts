import { useEffect, useMemo, useRef } from "react";
import type { ExpressionSpecification, Map as MapLibreMap } from "maplibre-gl";
import type { Position, SegmentFeatureCollection } from "../../types/data";
import type { ServicePattern, Station } from "../../types/network";
import type { GoalTrack } from "./goalTrack";
import { fitTitleLoop, usesCompactTitle } from "./railwayMapCamera";
import { mountTitleLoop, type TitleLoopController } from "./titleLoop";

interface TitleMapInput {
  readonly map: MapLibreMap | null;
  readonly active: boolean;
  /** Bumped when a replaced style dropped the layers. */
  readonly layersRevision: number;
  /** Bumped when the map or the ticket changed size. */
  readonly layoutRevision: number;
  readonly goalTrack: GoalTrack;
  /** The services of `goalTrack`; empty when the data has none. */
  readonly services: readonly ServicePattern[];
  readonly color: string | ExpressionSpecification;
  readonly geometry: SegmentFeatureCollection | undefined;
  readonly startStation: Station | undefined;
  /** Null while another title view (rules, credits) replaces the ticket. */
  readonly ticket: HTMLElement | null;
}

/** Draw the goal's lines and frame it in the map area the ticket leaves open. */
export function useTitleMap(input: TitleMapInput): void {
  const { map, active, layersRevision, layoutRevision, goalTrack, services, color, geometry, startStation, ticket } = input;
  const loopRef = useRef<TitleLoopController | null>(null);
  const framedForTicketRef = useRef<MapLibreMap | null>(null);
  const loopPositions = useMemo<readonly Position[]>(() => {
    const ids = new Set(services.map(({ id }) => id));
    const drawn = geometry?.features
      .filter((feature) => ids.has(feature.properties.serviceId))
      .flatMap((feature) => feature.geometry.coordinates) ?? [];
    return [...drawn, ...services.flatMap(({ platformCoordinates }) => Object.values(platformCoordinates))];
  }, [services, geometry]);

  useEffect(() => {
    if (!map || !active || services.length === 0) return;
    const pinPosition = startStation && (services.find(({ platformCoordinates }) => platformCoordinates[startStation.id])
      ?.platformCoordinates[startStation.id] ?? startStation.coordinates);
    const loop = mountTitleLoop(map, {
      goalTrack,
      color,
      stationPositions: services.flatMap(({ platformCoordinates }) => Object.values(platformCoordinates)),
      pin: startStation && pinPosition ? { name: startStation.name, position: pinPosition } : null,
    });
    loopRef.current = loop;
    return () => {
      loop.remove();
      loopRef.current = null;
    };
  }, [map, active, layersRevision, goalTrack, services, color, startStation]);

  useEffect(() => {
    if (!map || !active) return;
    loopRef.current?.setCompact(usesCompactTitle());
    // Rules and credits cover the map: keep the framing the player returns to.
    if (!ticket && framedForTicketRef.current === map) return;
    framedForTicketRef.current = ticket ? map : null;
    fitTitleLoop(map, loopPositions, ticket);
  }, [map, active, layersRevision, layoutRevision, services, color, startStation, loopPositions, ticket]);
}
