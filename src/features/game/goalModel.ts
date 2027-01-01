// The one place that turns a game's goal into progress and wording. Two kinds: ride the loop and return to the
// start, or cover every section of an operator, where a section counts once whichever way it is ridden.

import type { GameConfig, StationId } from "../../types/network";
import {
  coverageOutlook, coverageSections, isCoverageGoal, type MoveEvent, type RailwayNetwork, serviceCourse, targetHopDistances,
  targetSegmentIds,
} from "./engine";
import { coverageGoalCopy, type GoalCopy, loopGoalCopy } from "./goalCopy";
import { lineBadgeFor, type LineBadgeModel } from "./lineBadge";
import { JR_OPERATOR_IDS, type PresentationResolver } from "./presentationResolver";
import { coverageMilestones, LOOP_FULL_COUNT, LOOP_MILESTONES, type ProgressMilestone } from "./progressMilestones";

interface GoalSection {
  /** The counted id: one of `segmentIds`, the same for every direction that covers the section. */
  readonly id: string;
  readonly serviceId: string;
  readonly from: StationId;
  readonly to: StationId;
  readonly segmentIds: readonly string[];
}

export interface GoalModel {
  readonly kind: "loop" | "coverage";
  readonly copy: GoalCopy;
  /** In service and stop order. */
  readonly sections: readonly GoalSection[];
  readonly requiredCount: number;
  /** Counted ids; progress is measured on these after `toSectionIds`. */
  readonly sectionIds: readonly string[];
  /** Every directed segment that covers a section. */
  readonly segmentIds: ReadonlySet<string>;
  readonly milestones: readonly ProgressMilestone[];
  /** Where a fully ridden goal still has to go; null when the last section itself clears the game. */
  readonly returnStationId: StationId | null;
  /** The mark on the clear screen and the shared picture. */
  readonly badge: LineBadgeModel;
  /** Services the goal is played on: its own, and those that share its sections. */
  readonly serviceIds: readonly string[];
  /** Names of the lines that share the sections of a goal line that skips stations. */
  readonly sectionLineNames: readonly string[];
  /** Ridden segments by their counted ids; segments outside the goal stay as they are. */
  readonly toSectionIds: (segmentIds: readonly string[]) => readonly string[];
  readonly completedCount: (segmentIds: readonly string[]) => number;
}

/** What a caller needs to show progress as a count. */
export type GoalProgress = Pick<GoalModel, "requiredCount" | "completedCount">;

/** Everyday names of the operators that can be a goal; the data has their legal names. */
const OPERATOR_GOAL_NAMES: Readonly<Record<string, string>> = {
  東京地下鉄: "東京メトロ",
  東京都交通局: "都営地下鉄",
  東急電鉄: "東急",
  京王電鉄: "京王",
  小田急電鉄: "小田急",
  京浜急行電鉄: "京急",
  京成電鉄: "京成",
  相模鉄道: "相鉄",
  横浜市交通局: "横浜市営地下鉄",
};

const NAME_SEPARATOR = "・";

/** The map's goal button is 56px wide: room for four letters. */
const MAP_BUTTON_NAMES: Readonly<Record<string, string>> = {
  東京メトロ: "メトロ", 都営地下鉄: "都営", 横浜市営地下鉄: "横浜市営",
  大阪環状線: "環状線", "山手線・大阪環状線": "両環状",
};

/** A goal covers all lines of an operator, except with JR: those goals are about single lines. */
function coveredNames(
  serviceIds: readonly string[], network: RailwayNetwork, presentation: PresentationResolver,
): { readonly name: string; readonly linesName: string | undefined } {
  const operators = [...new Set(serviceIds.map((id) => network.servicesById.get(id)?.operator ?? id))];
  if (operators.every((operator) => JR_OPERATOR_IDS.has(operator))) {
    const name = serviceIds.map(presentation.serviceName).join(NAME_SEPARATOR);
    return { name, linesName: name };
  }
  return { name: operators.map((operator) => OPERATOR_GOAL_NAMES[operator] ?? operator).join(NAME_SEPARATOR), linesName: undefined };
}

function goalBadge(config: GameConfig, name: string, network: RailwayNetwork, presentation: PresentationResolver): LineBadgeModel {
  const serviceIds = config.coverServiceIds ?? [config.targetServiceId];
  const [serviceId, ...others] = serviceIds;
  if (serviceId === undefined || others.length > 0) return { groupId: "", code: null, color: null, name, textColor: null };
  return lineBadgeFor(serviceId, presentation, network.servicesById.get(serviceId)?.color);
}

function loopCopy({ targetServiceId, targetDirection }: GameConfig, segmentCount: number, network: RailwayNetwork,
  presentation: PresentationResolver): GoalCopy {
  const service = network.servicesById.get(targetServiceId);
  return loopGoalCopy({ name: presentation.serviceName(targetServiceId), segmentCount,
    directionLabel: service ? serviceCourse(service, targetDirection)?.label ?? "" : "" });
}

function loopSections(config: GameConfig, network: RailwayNetwork): readonly GoalSection[] {
  return targetSegmentIds(config, network).map((id) => {
    const { from, to } = network.segmentsById.get(id)!;
    return { id, serviceId: config.targetServiceId, from, to, segmentIds: [id] };
  });
}

export function createGoalModel(
  config: GameConfig,
  network: RailwayNetwork,
  presentation: PresentationResolver,
): GoalModel {
  const coverage = isCoverageGoal(config);
  const sections = coverage
    ? coverageSections(config, network).map((section): GoalSection => ({ ...section, id: section.segmentIds[0] }))
    : loopSections(config, network);
  // One hop of a line that skips stations covers several sections.
  const sectionsBySegment = new Map<string, string[]>();
  for (const { id, segmentIds } of sections) {
    for (const segmentId of segmentIds) sectionsBySegment.set(segmentId, [...sectionsBySegment.get(segmentId) ?? [], id]);
  }
  const toSectionIds = (segmentIds: readonly string[]): readonly string[] =>
    segmentIds.flatMap((segmentId) => sectionsBySegment.get(segmentId) ?? [segmentId]);
  const covered = coverage ? coveredNames(config.coverServiceIds ?? [], network, presentation) : null;
  const copy = covered ? coverageGoalCopy(covered.name, sections.length, covered.linesName)
    : loopCopy(config, sections.length, network, presentation);
  return {
    kind: coverage ? "coverage" : "loop",
    copy,
    sections,
    requiredCount: sections.length,
    sectionIds: sections.map(({ id }) => id),
    segmentIds: new Set(sectionsBySegment.keys()),
    milestones: !coverage && sections.length === LOOP_FULL_COUNT ? LOOP_MILESTONES : coverageMilestones(sections.length),
    returnStationId: coverage ? null : config.startStationId,
    badge: goalBadge(config, copy.name, network, presentation),
    serviceIds: [...config.coverServiceIds ?? [config.targetServiceId], ...config.sectionServiceIds ?? []],
    sectionLineNames: (config.sectionServiceIds ?? []).map(presentation.serviceName),
    toSectionIds,
    completedCount: (segmentIds) =>
      new Set(segmentIds.flatMap((segmentId) => sectionsBySegment.get(segmentId) ?? [])).size,
  };
}

/** The badge of the map's goal button, with a name that fits it. */
export function goalMapBadge({ badge }: Pick<GoalModel, "badge">): LineBadgeModel {
  return { ...badge, name: MAP_BUTTON_NAMES[badge.name] ?? badge.name };
}

/** Map features drawn as ridden. Sections may share track: it counts once none of them is open. */
export function completedGoalFeatureIds(
  goal: GoalModel,
  completedSegmentIds: readonly string[],
  network: RailwayNetwork,
): readonly string[] {
  const covered = new Set(goal.toSectionIds(completedSegmentIds));
  const featureIds = (sections: readonly GoalSection[]): string[] =>
    sections.flatMap(({ id }) => network.segmentsById.get(id)!.geometryFeatureIds);
  const open = new Set(featureIds(goal.sections.filter(({ id }) => !covered.has(id))));
  return [...new Set(featureIds(goal.sections.filter(({ id }) => covered.has(id))))].filter((id) => !open.has(id));
}

/** Hops from every station to the goal: its line, or the nearest section still to be covered. */
export function goalDistances(
  config: GameConfig,
  completedSegmentIds: readonly string[],
  network: RailwayNetwork,
): ReadonlyMap<StationId, number> {
  return isCoverageGoal(config)
    ? coverageOutlook({ config, completedSegmentIds }, network).distances
    : targetHopDistances(network, config.targetServiceId);
}

/**
 * Events of a move that covered a section for the first time, one for each section and under its counted id.
 * `completedSegmentIds` may already include the move: the engine marks a segment as new by direction, so the way
 * back over a covered section is dropped here.
 */
export function newGoalSegmentEvents(
  goal: GoalModel,
  events: readonly MoveEvent[],
  completedSegmentIds: readonly string[],
): readonly MoveEvent[] {
  const added = events.flatMap((event) => event.type === "segment-traversed" && event.newlyCompleted ? [event] : []);
  const addedIds = new Set(added.map(({ segmentId }) => segmentId));
  const covered = new Set(goal.toSectionIds(completedSegmentIds.filter((id) => !addedIds.has(id))));
  return added.filter(({ segmentId }) => goal.segmentIds.has(segmentId)).flatMap((event) =>
    goal.toSectionIds([event.segmentId]).filter((id) => !covered.has(id)).map((id) => {
      covered.add(id);
      return { ...event, segmentId: id };
    }));
}

/** A run of neighbouring sections still to be covered. */
export interface RemainingRun {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly sectionCount: number;
}

export interface GoalLineProgress {
  readonly groupId: string;
  readonly badge: LineBadgeModel;
  readonly completed: number;
  readonly total: number;
  readonly remaining: readonly RemainingRun[];
}

/** Progress of each line of the goal, in goal order. Coverage goals join neighbouring open sections into one run. */
export function goalLineProgress(
  goal: GoalModel,
  completedSegmentIds: readonly string[],
  network: RailwayNetwork,
  presentation: PresentationResolver,
): readonly GoalLineProgress[] {
  const covered = new Set(goal.toSectionIds(completedSegmentIds));
  const lines = new Map<string, { serviceId: string; completed: number; total: number; runs: GoalSection[][] }>();
  for (const section of goal.sections) {
    const groupId = presentation.lineGroupId(section.serviceId);
    const line = lines.get(groupId) ?? { serviceId: section.serviceId, completed: 0, total: 0, runs: [] };
    lines.set(groupId, line);
    line.total += 1;
    if (covered.has(section.id)) {
      line.completed += 1;
      continue;
    }
    const run = line.runs.at(-1);
    const previous = run?.at(-1);
    if (goal.kind === "coverage" && run && previous?.serviceId === section.serviceId && previous.to === section.from) run.push(section);
    else line.runs.push([section]);
  }
  return [...lines].map(([groupId, { serviceId, completed, total, runs }]) => ({
    groupId,
    badge: lineBadgeFor(serviceId, presentation, network.servicesById.get(serviceId)?.color),
    completed,
    total,
    remaining: runs.map((run) => {
      const first = run[0]!;
      return {
        id: first.id,
        from: presentation.serviceStationName(first.serviceId, first.from),
        to: presentation.serviceStationName(first.serviceId, run.at(-1)!.to),
        sectionCount: run.length,
      };
    }),
  }));
}
