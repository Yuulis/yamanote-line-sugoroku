import manifest from "../../public/data/manifest.json";
import segments from "../../public/data/segments.json";
import services from "../../public/data/services.json";
import stations from "../../public/data/stations.json";
import type { GoalId } from "../../src/features/editions/types";
import { buildRailwayNetwork, type RailwayNetwork } from "../../src/features/game/engine";
import { needsLoopBothWays } from "../../src/features/game/gameConfig";
import { createPresentationResolver, type PresentationResolver } from "../../src/features/game/presentationResolver";
import { raceGoal } from "../../src/features/multiplayer/raceGoals";
import type { UiPresentation } from "../../src/types/data";
import type { Segment, ServicePattern, Station } from "../../src/types/network";

/** By whether the Yamanote line runs both ways, which is all that goals differ in. */
const built = new Map<boolean, RailwayNetwork>();

/** Built on first use: start-up has a time limit, and lobbies never need it. */
export function gameNetwork(goal: GoalId): RailwayNetwork {
  const bothDirections = needsLoopBothWays(raceGoal(goal).config);
  const known = built.get(bothDirections);
  if (known) return known;
  const network = buildRailwayNetwork({
    dataVersion: manifest.dataVersion,
    // The pipeline validates these files before they are committed.
    stations: stations as unknown as Station[],
    services: services.services as unknown as ServicePattern[],
    segments: segments as unknown as Segment[],
  }, { bothDirections });
  built.set(bothDirections, network);
  return network;
}

let resolved: PresentationResolver | null = null;

/** Tells which services are one line, so that transfers count as on the clear screen. The same for every goal. */
export function gameLineGroups(network: RailwayNetwork): Pick<PresentationResolver, "sameLineGroup"> {
  resolved ??= createPresentationResolver(network, manifest.uiPresentation as unknown as UiPresentation);
  return resolved;
}
