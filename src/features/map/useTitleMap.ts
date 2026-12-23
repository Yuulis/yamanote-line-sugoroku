import { useEffect, useMemo, useRef } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { Position, SegmentFeatureCollection } from "../../types/data";
import type { ServicePattern, Station } from "../../types/network";
import { fitTitleLoop, usesCompactTitle } from "./railwayMapCamera";
import { mountTitleLoop, type TitleLoopController } from "./titleLoop";

interface TitleMapInput {
  readonly map: MapLibreMap | null;
  readonly active: boolean;
  /** Bumped when a replaced style dropped the layers. */
  readonly layersRevision: number;
  /** Bumped when the map or the ticket changed size. */
  readonly layoutRevision: number;
  readonly service: ServicePattern | undefined;
  readonly color: string;
  readonly geometry: SegmentFeatureCollection | undefined;
  readonly startStation: Station | undefined;
  /** Null while another title view (rules, credits) replaces the ticket. */
  readonly ticket: HTMLElement | null;
}

/** Draw the title loop and frame it in the map area the ticket leaves open. */
export function useTitleMap(input: TitleMapInput): void {
  const { map, active, layersRevision, layoutRevision, service, color, geometry, startStation, ticket } = input;
  const loopRef = useRef<TitleLoopController | null>(null);
  const framedForTicketRef = useRef<MapLibreMap | null>(null);
  const loopPositions = useMemo<readonly Position[]>(() => {
    if (!service) return [];
    const drawn = geometry?.features
      .filter((feature) => feature.properties.serviceId === service.id)
      .flatMap((feature) => feature.geometry.coordinates) ?? [];
    return [...drawn, ...Object.values(service.platformCoordinates)];
  }, [service, geometry]);

  useEffect(() => {
    if (!map || !active || !service) return;
    const pinPosition = startStation && (service.platformCoordinates[startStation.id] ?? startStation.coordinates);
    const loop = mountTitleLoop(map, {
      targetServiceId: service.id,
      color,
      stationPositions: Object.values(service.platformCoordinates),
      pin: startStation && pinPosition ? { name: startStation.name, position: pinPosition } : null,
    });
    loopRef.current = loop;
    return () => {
      loop.remove();
      loopRef.current = null;
    };
  }, [map, active, layersRevision, service, color, startStation]);

  useEffect(() => {
    if (!map || !active) return;
    loopRef.current?.setCompact(usesCompactTitle());
    // Rules and credits cover the map: keep the framing the player returns to.
    if (!ticket && framedForTicketRef.current === map) return;
    framedForTicketRef.current = ticket ? map : null;
    fitTitleLoop(map, loopPositions, ticket);
  }, [map, active, layersRevision, layoutRevision, service, color, startStation, loopPositions, ticket]);
}
