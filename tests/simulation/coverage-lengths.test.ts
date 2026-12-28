// Lengths of the operator-coverage goals (Issue #239) on the shipped network.
//   COVERAGE_GOAL=metro COVERAGE_POLICY=greedy COVERAGE_SHARE=1/2 \
//     npx vitest run --config vitest.simulation.config.ts coverage-lengths
// Run one process per setting; COVERAGE_OFFSET splits a setting into shards.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, it } from "vitest";
import { buildRailwayNetwork, nextStationId } from "../../src/features/game/engine";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import type { GameConfig, Segment, ServicePattern, Station } from "../../src/types/network";
import type { Policy } from "./item-engine/policy";
import { runProductionGame } from "./item-engine/runner";

const GOALS: Readonly<Record<string, { operator: string; startStationId: string }>> = {
  metro: { operator: "東京地下鉄", startStationId: "shibuya" },
  toei: { operator: "東京都交通局", startStationId: "shinjuku" },
  tokyu: { operator: "東急電鉄", startStationId: "shibuya" },
  keio: { operator: "京王電鉄", startStationId: "shinjuku" },
  odakyu: { operator: "小田急電鉄", startStationId: "shinjuku" },
  keikyu: { operator: "京浜急行電鉄", startStationId: "shinagawa" },
  keisei: { operator: "京成電鉄", startStationId: "ueno" },
  sotetsu: { operator: "相模鉄道", startStationId: "yokohama" },
  "yokohama-subway": { operator: "横浜市交通局", startStationId: "yokohama" },
};
const TURN_CAP = 20_000;

const read = <T>(file: string): T => JSON.parse(readFileSync(`public/data/${file}`, "utf8")) as T;

it.skipIf(process.env.COVERAGE_GOAL === undefined)("coverage goal lengths", () => {
  const { COVERAGE_GOAL: name = "", COVERAGE_POLICY: policy = "greedy", COVERAGE_SHARE: share = "1/2" } = process.env;
  const goal = GOALS[name];
  if (!goal) throw new Error(`Unknown COVERAGE_GOAL ${name}`);
  if (policy !== "greedy" && policy !== "random") throw new Error(`Unknown COVERAGE_POLICY ${policy}`);
  const [numerator, denominator] = share.split("/").map(Number) as [number, number];
  const offset = Number(process.env.COVERAGE_OFFSET ?? 0);
  const games = Number(process.env.COVERAGE_GAMES ?? 300);
  const deadline = Date.now() + Number(process.env.COVERAGE_SECONDS ?? 45) * 1000;

  const { services } = read<{ services: ServicePattern[] }>("services.json");
  const network = buildRailwayNetwork({
    dataVersion: read<{ dataVersion: string }>("manifest.json").dataVersion,
    stations: read<Station[]>("stations.json"), services, segments: read<Segment[]>("segments.json"),
  }, { bothDirections: true });
  const covered = services.filter((service) => service.operator === goal.operator);
  const first = covered.find((service) => service.stationIds.includes(goal.startStationId));
  if (!first) throw new Error(`${name} does not stop at ${goal.startStationId}`);
  const gameConfig: GameConfig = {
    ...ITEM_GAME_CONFIG, rulesetVersion: "coverage-measurement", goalArrivalPolicy: "pass-through",
    targetServiceId: first.id, startStationId: goal.startStationId,
    targetDirection: nextStationId(network, first.id, goal.startStationId, 1) === undefined ? -1 : 1,
    coverServiceIds: covered.map((service) => service.id),
    serviceLottery: { ...ITEM_GAME_CONFIG.serviceLottery, target: { kind: "share", numerator, denominator } },
  };

  const turns: number[] = [];
  for (let index = 0; index < games && Date.now() < deadline; index += 1) {
    // The first game of a shard also round-trips its save, replayed in full.
    const game = runProductionGame(network, `coverage-${offset + index}`, policy as Policy, TURN_CAP, { gameConfig }, index === 0);
    expect(game.error).toBeNull();
    expect(game.completed).toBe(true);
    turns.push(game.turns);
  }
  const output = resolve(process.env.COVERAGE_OUTPUT ?? ".claude/logs/coverage-lengths/turns.jsonl");
  mkdirSync(dirname(output), { recursive: true });
  appendFileSync(output, `${JSON.stringify({ goal: name, policy, share, offset, turns })}\n`);
}, 600_000);
