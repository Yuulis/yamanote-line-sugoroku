// Lengths of the shipped goals on the shipped network: the loop and the operator-coverage goals (Issue #239).
//   COVERAGE_GOAL=tokyo-metro COVERAGE_POLICY=random \
//     npx vitest run --config vitest.simulation.config.ts coverage-lengths
// COVERAGE_GOAL is the id of a goal. COVERAGE_START is the id of another of its start stations. COVERAGE_SHARE=1/2 tries another chance for the goal's lines.
// Run one process per setting; COVERAGE_OFFSET splits a setting into shards.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, it } from "vitest";
import { LOOP_GOAL_ID } from "../../src/features/editions/goalIds";
import { EDITIONS, goalFrom } from "../../src/features/editions/registry";
import { buildRailwayNetwork } from "../../src/features/game/engine";
import type { GameConfig, Segment, ServicePattern, Station } from "../../src/types/network";
import type { Policy } from "./item-engine/policy";
import { runProductionGame } from "./item-engine/runner";

const TURN_CAP = 20_000;

const read = <T>(file: string): T => JSON.parse(readFileSync(`public/data/${file}`, "utf8")) as T;

it.skipIf(process.env.COVERAGE_GOAL === undefined)("coverage goal lengths", () => {
  const { COVERAGE_GOAL: name = "", COVERAGE_POLICY: policy = "random", COVERAGE_SHARE: share } = process.env;
  const chosen = EDITIONS[0].goals!.find(({ id }) => id === name);
  if (!chosen) throw new Error(`Unknown COVERAGE_GOAL ${name}`);
  const start = process.env.COVERAGE_START;
  const goal = goalFrom(chosen, start ?? null);
  if (start !== undefined && goal.config.startStationId !== start) throw new Error(`Unknown COVERAGE_START ${start}`);
  if (policy !== "greedy" && policy !== "random") throw new Error(`Unknown COVERAGE_POLICY ${policy}`);
  const offset = Number(process.env.COVERAGE_OFFSET ?? 0);
  const games = Number(process.env.COVERAGE_GAMES ?? 300);
  const deadline = Date.now() + Number(process.env.COVERAGE_SECONDS ?? 45) * 1000;

  const { services } = read<{ services: ServicePattern[] }>("services.json");
  const network = buildRailwayNetwork({
    dataVersion: read<{ dataVersion: string }>("manifest.json").dataVersion,
    stations: read<Station[]>("stations.json"), services, segments: read<Segment[]>("segments.json"),
  }, { bothDirections: goal.id !== LOOP_GOAL_ID });
  const lottery = goal.config.serviceLottery;
  const [numerator, denominator] = (share ?? "").split("/").map(Number) as [number, number];
  const gameConfig: GameConfig = share === undefined ? goal.config
    : { ...goal.config, serviceLottery: { ...lottery, target: { kind: "share", numerator, denominator } } };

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
  appendFileSync(output, `${JSON.stringify({ goal: name, policy, ...(start === undefined ? {} : { start }), share: share ?? lottery.target, offset, turns })}\n`);
}, 600_000);
