import type { RailwayNetwork } from "../game/engine";
import { lineBadgeFor, type LineBadgeModel } from "../game/lineBadge";
import type { PresentationResolver } from "../game/presentationResolver";

export interface CoverageCount {
  readonly covered: number;
  readonly total: number;
}

export interface LineCoverage extends CoverageCount {
  readonly id: string;
  readonly badge: LineBadgeModel;
}

export interface OperatorCoverage extends CoverageCount {
  readonly name: string;
  readonly lines: readonly LineCoverage[];
}

export interface Coverage extends CoverageCount {
  readonly operators: readonly OperatorCoverage[];
}

const ID_SEPARATOR = ":";
const PERCENT = 100;
const PERCENT_DECIMALS = 10;

/**
 * One id for both directions of a segment, so riding either way covers it.
 * Segment ids are `<part>:<from>:<to>` (data/README.md) and stay the same in every edition; the part is the service, or
 * for a line that parts the stretch it was before its stretches were joined.
 */
export function coverageId(segmentId: string): string {
  const [serviceId, from, to, ...rest] = segmentId.split(ID_SEPARATOR);
  if (!serviceId || !from || !to || rest.length > 0) return segmentId;
  return (from < to ? [serviceId, from, to] : [serviceId, to, from]).join(ID_SEPARATOR);
}

/** Stored ids that this edition's network does not have are other editions' lines; they stay out of the count. */
export function deriveCoverage(
  coveredIds: readonly string[],
  network: RailwayNetwork,
  presentation: PresentationResolver,
): Coverage {
  const covered = new Set(coveredIds);
  const idsByOperator = new Map<string, Map<string, { serviceId: string; ids: Set<string> }>>();
  for (const { id, serviceId } of network.segmentsById.values()) {
    const operator = network.servicesById.get(serviceId)?.operator ?? "";
    const lines = idsByOperator.get(operator) ?? new Map<string, { serviceId: string; ids: Set<string> }>();
    idsByOperator.set(operator, lines);
    const lineId = presentation.lineGroupId(serviceId);
    const line = lines.get(lineId) ?? { serviceId, ids: new Set<string>() };
    lines.set(lineId, line);
    line.ids.add(coverageId(id));
  }
  const operators = [...idsByOperator].map(([name, lines]): OperatorCoverage => {
    const counted = [...lines].map(([id, { serviceId, ids }]): LineCoverage => ({
      id,
      badge: lineBadgeFor(serviceId, presentation, network.servicesById.get(serviceId)?.color),
      covered: [...ids].filter((segmentId) => covered.has(segmentId)).length,
      total: ids.size,
    }));
    return { name, lines: counted, ...sum(counted) };
  });
  return { operators, ...sum(operators) };
}

function sum(counts: readonly CoverageCount[]): CoverageCount {
  return counts.reduce<CoverageCount>(
    (all, count) => ({ covered: all.covered + count.covered, total: all.total + count.total }),
    { covered: 0, total: 0 },
  );
}

/** Rounded down, so 100% is shown only when nothing is left. */
export function coveragePercentText({ covered, total }: CoverageCount): string {
  const tenths = total === 0 ? 0 : Math.floor((covered * PERCENT * PERCENT_DECIMALS) / total);
  return covered === total && total > 0 ? "100%" : `${(tenths / PERCENT_DECIMALS).toFixed(1)}%`;
}
