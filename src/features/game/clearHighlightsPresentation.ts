import type { ItemKind } from "../../types/network";
import type { RailwayNetwork } from "./engine";
import type { ClearHighlights } from "./clearResult";
import { ITEM_DESCRIPTIONS } from "./itemPresentation";
import { lineBadgeFor, type LineBadgeModel } from "./lineBadge";
import { mainStationName, serviceName, stationName } from "./presentation";
import type { PresentationResolver } from "./presentationResolver";

export interface ClearHighlightRow {
  readonly key: "longest-ride" | "most-used-line" | "farthest-station" | "used-items" | "avoided-items";
  readonly label: string;
  /** The whole value as one text. The fields below are the same value in parts, for the drawing. */
  readonly value: string;
  readonly line: LineBadgeModel | null;
  readonly figure: string;
  readonly detail: string;
  readonly items: readonly { readonly kind: ItemKind; readonly text: string }[];
}

export interface ClearHighlightContext {
  readonly network: RailwayNetwork;
  readonly presentation: PresentationResolver;
  readonly startStationId: string;
  /** The loop line, left out of the most used line; null when the goal has no such line. */
  readonly targetServiceId: string | null;
}

const NO_ITEMS_TEXT = "なし";
const ITEM_SEPARATOR = "、";
const DISTANCE_FRACTION_DIGITS = 1;

/** A line group id is a service id when the edition defines no group for it, so both resolve through one lookup. */
function lineGroupBadge(groupId: string, { network, presentation }: ClearHighlightContext): LineBadgeModel {
  const group = presentation.lineGroups().find((candidate) => candidate.id === groupId);
  const serviceId = group?.serviceIds[0] ?? groupId;
  return {
    ...lineBadgeFor(serviceId, presentation, network.servicesById.get(serviceId)?.color),
    name: group?.name ?? serviceName(network, groupId, presentation),
  };
}

type HighlightHead = Pick<ClearHighlightRow, "key" | "label">;

function lineRow(head: HighlightHead, line: LineBadgeModel, figure: string, detail = ""): ClearHighlightRow {
  return { ...head, value: `${line.name} ${figure}${detail}`, line, figure, detail, items: [] };
}

function itemRow<Kind extends ItemKind>(head: HighlightHead, counts: ReadonlyMap<Kind, number>): ClearHighlightRow {
  const items = [...counts].map(([kind, count]) => ({ kind, text: `${ITEM_DESCRIPTIONS[kind].name}×${count}` }));
  const value = items.length === 0 ? NO_ITEMS_TEXT : items.map(({ text }) => text).join(ITEM_SEPARATOR);
  return { ...head, value, line: null, figure: items.length === 0 ? value : "", detail: "", items };
}

/** On-screen highlight rows in display order. A row without a value is omitted; item rows read 「なし」 when empty. */
export function buildClearHighlightRows(
  highlights: ClearHighlights,
  context: ClearHighlightContext,
): readonly ClearHighlightRow[] {
  const { network, presentation } = context;
  const rows: ClearHighlightRow[] = [];
  const { longestRide, mostUsedLine, farthestStation } = highlights;
  if (longestRide) {
    rows.push(lineRow(
      { key: "longest-ride", label: "最長の乗車" },
      lineGroupBadge(longestRide.groupId, context),
      `${longestRide.count}駅`,
      `（${stationName(network, longestRide.fromStationId, presentation)}→${
        stationName(network, longestRide.toStationId, presentation)}）`,
    ));
  }
  if (mostUsedLine) {
    rows.push(lineRow(
      { key: "most-used-line", label: context.targetServiceId === null ? "最も使った路線"
        : `最も使った路線（${serviceName(network, context.targetServiceId, presentation)}以外）` },
      lineGroupBadge(mostUsedLine.groupId, context),
      `${mostUsedLine.count}区間`,
    ));
  }
  if (farthestStation) {
    const figure = stationName(network, farthestStation.stationId, presentation);
    const detail = `（${mainStationName(network, context.startStationId, presentation)}から ${
      farthestStation.distanceKm.toFixed(DISTANCE_FRACTION_DIGITS)}km）`;
    rows.push({ key: "farthest-station", label: "一番遠くまで行った駅", value: `${figure}${detail}`, line: null, figure, detail, items: [] });
  }
  rows.push(itemRow({ key: "used-items", label: "使ったアイテム" }, highlights.usedItems));
  rows.push(itemRow({ key: "avoided-items", label: "避けた不利なアイテム" }, highlights.avoidedItems));
  return rows;
}
