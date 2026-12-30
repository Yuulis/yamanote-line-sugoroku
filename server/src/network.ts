import manifest from "../../public/data/manifest.json";
import segments from "../../public/data/segments.json";
import services from "../../public/data/services.json";
import stations from "../../public/data/stations.json";
import { buildRailwayNetwork, type RailwayNetwork } from "../../src/features/game/engine";
import type { Segment, ServicePattern, Station } from "../../src/types/network";

let built: RailwayNetwork | null = null;

/** Built on first use: start-up has a time limit, and lobbies never need it. */
export function gameNetwork(): RailwayNetwork {
  built ??= buildRailwayNetwork({
    dataVersion: manifest.dataVersion,
    // The pipeline validates these files before they are committed.
    stations: stations as unknown as Station[],
    services: services.services as unknown as ServicePattern[],
    segments: segments as unknown as Segment[],
  });
  return built;
}
