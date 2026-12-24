import type { GameState, ItemGameState } from "../../types/network";
import type { EditionDisplay } from "../editions/types";
import type { RouteImageInput, RouteImageRailwayCredit } from "../map/routeImage";
import type { ClearResult, ClearRoute } from "./clearResult";
import { deriveCollectionProgress, type CollectionVisit } from "./collectionProgress";
import type { RailwayNetwork } from "./engine";
import { lineBadgeFor, type LineBadgeModel } from "./lineBadge";
import { stationName } from "./presentation";
import type { PresentationResolver } from "./presentationResolver";
import { RESULT_SHARE_SITE_URL } from "./shareText";

type HistoryRecord = (GameState | ItemGameState)["movementHistory"][number];

function visitOf(record: HistoryRecord): CollectionVisit {
  return "kind" in record && record.kind === "deadhead"
    ? { traversedSegmentIds: record.traversedSegmentIds, relocationDestinationId: record.toStationId }
    : { traversedSegmentIds: record.traversedSegmentIds };
}

/** One mark per line group, in the order of the first ride, in the colours the route is drawn with. */
function riddenLineBadges(route: ClearRoute, presentation: PresentationResolver): readonly LineBadgeModel[] {
  const badges = new Map<string, LineBadgeModel>();
  for (const { lineGroupId, serviceId, color } of route.legs) {
    if (!badges.has(lineGroupId)) badges.set(lineGroupId, lineBadgeFor(serviceId, presentation, color));
  }
  return [...badges.values()];
}

/** Everything the shared picture shows, from the published result; null when the route cannot be drawn. */
export function buildRouteImageInput({ game, result, network, presentation, display, railwayCredit }: {
  readonly game: GameState | ItemGameState;
  readonly result: ClearResult;
  readonly network: RailwayNetwork;
  readonly presentation: PresentationResolver;
  readonly display: EditionDisplay;
  readonly railwayCredit: RouteImageRailwayCredit;
}): RouteImageInput | null {
  if (!result.route) return null;
  const { startStationId, targetServiceId } = game.config;
  return {
    route: result.route,
    title: display.title,
    editionName: display.subtitle,
    logoUrl: display.logoImageUrl ?? null,
    summary: result.summary,
    collection: deriveCollectionProgress(startStationId, game.movementHistory.map(visitOf), network, presentation),
    targetLine: lineBadgeFor(targetServiceId, presentation, network.servicesById.get(targetServiceId)?.color),
    riddenLines: riddenLineBadges(result.route, presentation),
    goalName: stationName(network, startStationId, presentation),
    siteLabel: new URL(RESULT_SHARE_SITE_URL).host,
    railwayCredit,
  };
}
