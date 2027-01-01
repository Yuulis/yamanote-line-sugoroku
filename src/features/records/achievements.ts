import { HARMFUL_ITEM_KINDS, type ItemEvent } from "../../types/network";
import { isCoverageGoal, type RailwayNetwork, type SavedGameState } from "../game/engine";
import { DEFAULT_GAME_CONFIG } from "../game/gameConfig";
import type { PresentationResolver } from "../game/presentationResolver";
import { type Coverage, type CoverageCount, coverageId, deriveCoverage } from "./coverage";

export type AchievementGroupId = "loop" | "stop" | "coverage" | "trip" | "hidden";

export interface AchievementProgress {
  readonly value: number;
  readonly goal: number;
}

/** What an achievement is judged by: all cleared games, and one game when there is one to judge. */
interface AchievementFacts {
  /** Laps of the Yamanote Line; clears of other goals do not count. */
  readonly clears: number;
  readonly coverage: Coverage;
  readonly network: RailwayNetwork;
  readonly game: SavedGameState | null;
}

export interface Achievement {
  /** Stored in the records: never rename or reuse one. */
  readonly id: string;
  readonly group: AchievementGroupId;
  readonly name: string;
  readonly condition: string;
  /** Adds up over cleared games, so the records screen can show how far it is. */
  readonly cumulative: boolean;
  readonly progress: (facts: AchievementFacts) => AchievementProgress;
}

export const ACHIEVEMENT_GROUPS: readonly { readonly id: AchievementGroupId; readonly name: string }[] = [
  { id: "loop", name: "一周" },
  { id: "stop", name: "途中下車" },
  { id: "coverage", name: "踏破" },
  { id: "trip", name: "旅" },
  { id: "hidden", name: "隠し実績" },
];

const PERCENT = 100;
const OPERATORS_IN_ONE_GAME = 8;
const LONG_GAME_TURNS = 200;

type Rule = Omit<Achievement, "group" | "cumulative">;

function group(id: AchievementGroupId, cumulative: boolean, rules: readonly Rule[]): Achievement[] {
  return rules.map((rule) => ({ ...rule, group: id, cumulative }));
}

function once(met: (game: SavedGameState, network: RailwayNetwork) => boolean): Rule["progress"] {
  return ({ game, network }) => ({ value: game !== null && met(game, network) ? 1 : 0, goal: 1 });
}

/** Laps of the Osaka Loop Line are a goal of their own. */
export function isYamanoteLap({ config }: Pick<SavedGameState, "config">): boolean {
  return !isCoverageGoal(config) && config.targetServiceId === DEFAULT_GAME_CONFIG.targetServiceId;
}

function onLap(met: (game: SavedGameState) => boolean): Rule["progress"] {
  return once((game) => game.status === "completed" && isYamanoteLap(game) && met(game));
}

function itemEvents(game: SavedGameState): ItemEvent[] {
  return game.movementHistory.flatMap((move) => "itemEvents" in move ? move.itemEvents : []);
}

function clearedGames(goal: number): Rule["progress"] {
  return ({ clears }) => ({ value: clears, goal });
}

function wholeLines(goal: number): Rule["progress"] {
  return ({ coverage }) => ({
    value: coverage.operators.flatMap(({ lines }) => lines).filter(({ covered, total }) => covered === total).length, goal,
  });
}

function allOf(find: (coverage: Coverage) => CoverageCount | undefined): Rule["progress"] {
  return ({ coverage }) => {
    const count = find(coverage);
    return { value: count?.covered ?? 0, goal: count?.total ?? 0 };
  };
}

function operator(name: string): Rule["progress"] {
  return allOf(({ operators }) => operators.find((entry) => entry.name === name));
}

function line(id: string): Rule["progress"] {
  return allOf(({ operators }) => operators.flatMap(({ lines }) => lines).find((entry) => entry.id === id));
}

/** Several lines as one count: 東京都交通局 also runs a tram and a guideway line, which are no part of its subway. */
function lines(ids: readonly string[]): Rule["progress"] {
  return ({ coverage }) => {
    const found = coverage.operators.flatMap((entry) => entry.lines).filter(({ id }) => ids.includes(id));
    return {
      value: found.reduce((sum, { covered }) => sum + covered, 0),
      goal: found.reduce((sum, { total }) => sum + total, 0),
    };
  };
}

function share(percent: number): Rule["progress"] {
  return ({ coverage: { covered, total } }) => ({ value: covered, goal: Math.ceil((total * percent) / PERCENT) });
}

function stop(id: string, stationId: string, name: string): Rule {
  return {
    id, name: `${name}で途中下車`, condition: `移動の終わりに${name}に止まる`,
    progress: once((game) => game.movementHistory.some((move) => move.toStationId === stationId)),
  };
}

function riddenOperators(game: SavedGameState, network: RailwayNetwork): number {
  return new Set(game.movementHistory.flatMap((move) => move.traversedSegmentIds).map((id) => {
    const segment = network.segmentsById.get(id);
    return segment && network.servicesById.get(segment.serviceId)?.operator;
  }).filter(Boolean)).size;
}

function hitByEveryHarmfulItem(game: SavedGameState): boolean {
  const hit = new Set(itemEvents(game).flatMap((event) => event.type === "harmful-scheduled" ? [event.item] : []));
  return HARMFUL_ITEM_KINDS.every((kind) => hit.has(kind));
}

const TOEI_SUBWAY_LINE_IDS: readonly string[] = ["toei-asakusa", "toei-mita", "toei-shinjuku", "toei-oedo"];

/** In the order shown. How often each one comes up was measured with simulated games (Issue #236). */
export const ACHIEVEMENTS: readonly Achievement[] = [
  ...group("loop", true, [
    { id: "first-clear", name: "はじめての一周", condition: "山手線一周をクリアする", progress: clearedGames(1) },
    { id: "clears-10", name: "一周の常連", condition: "山手線一周を10回クリアする", progress: clearedGames(10) },
  ]),
  ...group("loop", false, [
    { id: "within-50-turns", name: "急ぎ足の一周", condition: "50ターン以内で山手線一周をクリアする", progress: onLap(({ turn }) => turn <= 50) },
    { id: "within-20-turns", name: "電光石火の一周", condition: "20ターン以内で山手線一周をクリアする", progress: onLap(({ turn }) => turn <= 20) },
    { id: "no-items-used", name: "運まかせの一周", condition: "券と回送列車を使わず山手線一周をクリアする",
      progress: onLap((game) => itemEvents(game).every(({ type }) => type !== "consumed")) },
  ]),
  ...group("stop", false, [
    stop("stop-atami", "atami", "熱海"),
    stop("stop-narita-airport", "narita-airport-terminal-1", "成田空港"),
    stop("stop-umi-shibaura", "umi-shibaura", "海芝浦"),
    stop("stop-katase-enoshima", "odakyu-katase-enoshima", "片瀬江ノ島"),
    stop("stop-choshi", "choshi", "銚子"),
    stop("stop-namie", "namie", "浪江"),
  ]),
  ...group("coverage", true, [
    { id: "lines-10", name: "10路線を踏破", condition: "10路線の全区間に乗る", progress: wholeLines(10) },
    { id: "lines-50", name: "50路線を踏破", condition: "50路線の全区間に乗る", progress: wholeLines(50) },
    { id: "line-oedo", name: "大江戸線を踏破", condition: "大江戸線の全区間に乗る", progress: line("toei-oedo") },
    { id: "operator-metro", name: "東京メトロを踏破", condition: "東京メトロの全区間に乗る", progress: operator("東京地下鉄") },
    { id: "operator-toei", name: "都営地下鉄を踏破", condition: "都営地下鉄の全区間に乗る", progress: lines(TOEI_SUBWAY_LINE_IDS) },
    { id: "coverage-25", name: "制覇率25%", condition: "全区間の25%に乗る", progress: share(25) },
    { id: "coverage-50", name: "制覇率50%", condition: "全区間の50%に乗る", progress: share(50) },
    { id: "coverage-75", name: "制覇率75%", condition: "全区間の75%に乗る", progress: share(75) },
    { id: "coverage-100", name: "全区間を制覇", condition: "すべての区間に乗る", progress: share(100) },
  ]),
  ...group("trip", false, [
    { id: "operators-8", name: "8事業者を乗り比べ", condition: "1回のゲームで8つの事業者に乗る",
      progress: once((game, network) => riddenOperators(game, network) >= OPERATORS_IN_ONE_GAME) },
  ]),
  ...group("hidden", false, [
    { id: "every-harmful-item", name: "踏んだり蹴ったり", condition: "1回のゲームで遅延・運休・寄り道・寝過ごしをすべて受ける",
      progress: once(hitByEveryHarmfulItem) },
    { id: "over-200-turns", name: "果てしない一周", condition: "200ターン以上かけて山手線一周をクリアする", progress: onLap(({ turn }) => turn >= LONG_GAME_TURNS) },
  ]),
];

function isMet({ value, goal }: AchievementProgress): boolean {
  return goal > 0 && value >= goal;
}

/** Ids whose condition holds for these cleared games together with `game`, cleared or not. */
export function metAchievementIds(facts: AchievementFacts): string[] {
  return ACHIEVEMENTS.filter(({ progress }) => isMet(progress(facts))).map(({ id }) => id);
}

/** Ids of every segment ridden so far, as sorted `coverageId`s. */
export function addRiddenSegments(segmentIds: readonly string[], game: Pick<SavedGameState, "movementHistory">): string[] {
  return [...new Set([...segmentIds,
    ...game.movementHistory.flatMap((move) => move.traversedSegmentIds.map(coverageId))])].sort();
}

export interface CumulativeRecords {
  /** Laps of the Yamanote Line. */
  readonly clears: number;
  readonly segmentIds: readonly string[];
  /** Achievements already confirmed by a clear. */
  readonly achievedIds: ReadonlySet<string>;
}

/**
 * Achievements whose condition the latest turn of a running game fulfilled. They are only
 * announced: the clear confirms them. Those that need the clear itself never appear here.
 */
export function achievedByLatestTurn(
  game: SavedGameState,
  { clears, segmentIds, achievedIds }: CumulativeRecords,
  network: RailwayNetwork,
  presentation: PresentationResolver,
): Achievement[] {
  const met = (state: SavedGameState): Set<string> => new Set(metAchievementIds({
    clears, network, game: state, coverage: deriveCoverage(addRiddenSegments(segmentIds, state), network, presentation),
  }));
  const before = met({ ...game, movementHistory: game.movementHistory.slice(0, -1) } as SavedGameState);
  const after = met(game);
  return ACHIEVEMENTS.filter(({ id }) => after.has(id) && !before.has(id) && !achievedIds.has(id));
}

/** The condition of a hidden achievement, to be told once it is reached; the others show theirs from the start. */
export function revealedCondition({ group, condition }: Achievement): string | undefined {
  return group === "hidden" ? condition : undefined;
}

export function achievementNames(ids: readonly string[]): string[] {
  return ACHIEVEMENTS.filter(({ id }) => ids.includes(id)).map((achievement) => {
    const condition = revealedCondition(achievement);
    return condition ? `${achievement.name}（${condition}）` : achievement.name;
  });
}
