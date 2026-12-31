import { serviceCourse } from "../../src/features/game/engine/network";
import { createGame, playTurn } from "../e2e/fixtures/productGame";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  moveByRoll,
  restoreGame,
  serializeGame,
  targetSegmentIds,
} from "../../src/features/game/engine";
import { isItemSave, createGame as createClassicGame } from "../../src/features/game/engine";
import { CLASSIC_GAME_CONFIG, DEFAULT_GAME_CONFIG } from "../../src/features/game/gameConfig";
import type { GameConfig, ItemGameState } from "../../src/types/network";
import { readSave, type StorageLike } from "../../src/features/game/store/persistence";
import { loadBundle } from "../e2e/fixtures/bundle";
import { LEGACY_CAPITAL_REGION_CONFIG } from "./fixtures/legacyConfig";

interface FreezeContract {
  counts: { directedSegments: number; services: number; stationGroups: number };
  ruleset: {
    id: string;
    targetServiceId: string;
    startStationId: string;
    targetDirection: 1 | -1;
    goalArrivalPolicy: string;
    serviceLottery: GameConfig["serviceLottery"];
    directionLottery: GameConfig["directionLottery"];
  };
}

interface ProductCatalog {
  services: { id: string; stationIds: string[] }[];
  stationIds: string[];
}

interface ServiceEvidence {
  services: { id: string; circular: boolean }[];
}

interface OldSaveProvenance {
  bundleDataVersion: string;
  bundleSha256: Record<string, string>;
  config: GameConfig;
  fixtureFileSha256: string;
  seed: string;
  turns: number;
  saveSha256: string;
}

interface EditionSaveCompatibility {
  sourceSha256: string;
  resumedSaveSha256: string;
  nextTurnSaveSha256: string;
}

const { network, data } = await loadBundle("real");
const freeze = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../.claude/docs/plans/tokyo-suburban-s0-freeze.json", import.meta.url)), "utf8"),
) as FreezeContract;
const readTables = <T>(path: string): T => JSON.parse(readFileSync(fileURLToPath(new URL(`../../data/${path}`, import.meta.url)), "utf8")) as T;
/** What v1.0.0 to v2.1.0 shipped, and what the bundle has now: more lines, and lines on to their real end (#261). */
const frozenCatalogue = readTables<ProductCatalog>("staging/tokyo-suburban-assembled/overrides/expected-catalog.json");
const catalogue = readTables<ProductCatalog>("overrides/expected-catalog.json");
const serviceEvidence = readTables<ServiceEvidence>("overrides/services.json");
/** The catalogue counts a line that parts as several services; the bundle joins them under the id of the line (#261). */
const lineOf = new Map((JSON.parse(
  readFileSync(fileURLToPath(new URL("../../data/overrides/branched_services.json", import.meta.url)), "utf8"),
) as { services: { id: string; members: string[] }[] }).services.flatMap(({ id, members }) => members.map((member) => [member, id] as const)));
const lineIdOf = (serviceId: string): string => lineOf.get(serviceId) ?? serviceId;
const oldSave = readFileSync(
  fileURLToPath(new URL("../e2e/fixtures/old-capital-region-save.json", import.meta.url)),
  "utf8",
).trimEnd();
const oldSaveProvenance = JSON.parse(
  readFileSync(fileURLToPath(new URL("../e2e/fixtures/old-capital-region-save.provenance.json", import.meta.url)), "utf8"),
) as OldSaveProvenance;
const editionSaveCompatibility = JSON.parse(
  readFileSync(fileURLToPath(new URL("./fixtures/edition-save-compatibility.json", import.meta.url)), "utf8"),
) as EditionSaveCompatibility;
const preEditionSave = readFileSync(
  fileURLToPath(new URL("../e2e/fixtures/tokyo-suburban-before-clear-save.json", import.meta.url)),
  "utf8",
).trimEnd();

function memoryStorage(value: string): StorageLike & { value: string | null } {
  let stored: string | null = value;
  return {
    get value() { return stored; },
    getItem: () => stored,
    removeItem: () => { stored = null; },
    setItem: (_key, next) => { stored = next; },
  };
}

describe("frozen Tokyo suburban runtime contract", () => {
  it("maps every frozen rule field and the prose goal to the engine policy", () => {
    expect(freeze.ruleset).toMatchObject({
      id: "tokyo-suburban-1",
      goalArrivalPolicy: "all 30 jr-yamanote outer directed segments, then arrive shimbashi",
    });
    expect(CLASSIC_GAME_CONFIG).toEqual({
      rulesetVersion: freeze.ruleset.id,
      targetServiceId: freeze.ruleset.targetServiceId,
      startStationId: freeze.ruleset.startStationId,
      targetDirection: freeze.ruleset.targetDirection,
      goalArrivalPolicy: "truncate-on-target-service",
      serviceLottery: freeze.ruleset.serviceLottery,
      directionLottery: freeze.ruleset.directionLottery,
    });
    expect(CLASSIC_GAME_CONFIG.goalArrivalPolicy).toBe("truncate-on-target-service");
  });

  it("matches the reviewed catalogue and directed-segment formula", () => {
    expect(data.services.ok).toBe(true);
    expect(data.manifest.ok).toBe(true);
    if (data.manifest.ok) expect(data.manifest.value.schemaVersion).toBe(3);
    expect(catalogue.services).toHaveLength(200);
    expect(network.stationsById.size).toBe(2_519);
    const stationsByLine = new Map<string, Set<string>>();
    for (const { id, stationIds } of catalogue.services) {
      stationsByLine.set(lineIdOf(id), new Set([...stationsByLine.get(lineIdOf(id)) ?? [], ...stationIds]));
    }
    expect(stationsByLine.size).toBe(185);
    expect([...network.servicesById.keys()]).toEqual([...stationsByLine.keys()]);
    for (const { id, stationIds } of catalogue.services) {
      if (!lineOf.has(id)) expect(network.servicesById.get(id)!.stationIds).toEqual(stationIds);
    }
    for (const [id, stationIds] of stationsByLine) {
      expect([...network.servicesById.get(id)!.stationIds].sort(), id).toEqual([...stationIds].sort());
    }
    expect([...network.stationsById.keys()].sort()).toEqual([...catalogue.stationIds].sort());

    const circularById = new Map(serviceEvidence.services.map((service) => [service.id, service.circular]));
    expect(circularById.size).toBe(catalogue.services.length);
    const expectedDirectedSegments = catalogue.services.reduce((count, service) => {
      const circular = circularById.get(service.id);
      expect(circular).toBeDefined();
      const pairCount = circular ? service.stationIds.length : service.stationIds.length - 1;
      return count + pairCount * (service.id === freeze.ruleset.targetServiceId ? 1 : 2);
    }, 0);
    expect(expectedDirectedSegments).toBe(6_106);
    expect(network.segmentsById.size).toBe(expectedDirectedSegments);

    for (const service of catalogue.services) {
      const circular = circularById.get(service.id)!;
      const pairCount = circular ? service.stationIds.length : service.stationIds.length - 1;
      for (let index = 0; index < pairCount; index += 1) {
        const from = service.stationIds[index]!;
        const to = service.stationIds[(index + 1) % service.stationIds.length]!;
        expect(network.segmentsByEndpoints.has(JSON.stringify([lineIdOf(service.id), from, to]))).toBe(true);
        expect(network.segmentsByEndpoints.has(JSON.stringify([lineIdOf(service.id), to, from]))).toBe(
          service.id !== freeze.ruleset.targetServiceId,
        );
      }
    }
  });

  it("still has every station and section of the frozen catalogue, so records from before keep counting", () => {
    expect(frozenCatalogue.services).toHaveLength(freeze.counts.services);
    expect(frozenCatalogue.stationIds).toHaveLength(freeze.counts.stationGroups);
    expect(frozenCatalogue.stationIds.filter((id) => !network.stationsById.has(id))).toEqual([]);
    const lost = frozenCatalogue.services.flatMap(({ id, stationIds }) => stationIds.slice(1)
      .map((to, index) => `${id}:${stationIds[index]!}:${to}`).filter((segmentId) => !network.segmentsById.has(segmentId)));
    expect(lost).toEqual([]);
  });

  it("keeps the Yamanote one-way target and both directions all along the Oedo Line", () => {
    const target = network.servicesById.get(freeze.ruleset.targetServiceId)!;
    expect(target.circular).toBe(true);
    const targetIds = targetSegmentIds(DEFAULT_GAME_CONFIG, network);
    expect(targetIds).toHaveLength(30);
    for (let index = 0; index < target.stationIds.length; index += 1) {
      const from = target.stationIds[index]!;
      const to = target.stationIds[(index + 1) % target.stationIds.length]!;
      expect(network.segmentsByEndpoints.has(JSON.stringify([target.id, from, to]))).toBe(true);
      expect(network.segmentsByEndpoints.has(JSON.stringify([target.id, to, from]))).toBe(false);
    }

    const oedo = serviceCourse(network.servicesById.get("toei-oedo")!, -4)!.stationIds; // from 光が丘 to the last stop
    expect(oedo).toHaveLength(39); // 38 stations: the train calls at 都庁前 twice
    expect(oedo.filter((id) => id === "toei-tochomae")).toHaveLength(2);
    for (let index = 0; index < oedo.length - 1; index += 1) {
      const from = oedo[index]!;
      const to = oedo[index + 1]!;
      expect(network.segmentsByEndpoints.has(JSON.stringify(["toei-oedo", from, to]))).toBe(true);
      expect(network.segmentsByEndpoints.has(JSON.stringify(["toei-oedo", to, from]))).toBe(true);
    }
  });

  it("requires all target segments before returning to Shimbashi and truncates remaining pips", () => {
    const targetIds = targetSegmentIds(CLASSIC_GAME_CONFIG, network);
    let state = createClassicGame(CLASSIC_GAME_CONFIG, "product-goal-truncation", network);
    for (let index = 0; index < targetIds.length - 1; index += 1) {
      state = moveByRoll(state, 1, network, { serviceId: CLASSIC_GAME_CONFIG.targetServiceId, direction: 1 }).state;
      expect(state.status).toBe("playing");
    }
    const result = moveByRoll(state, 6, network, null);
    expect(result.state).toMatchObject({ status: "completed", currentStationId: "shimbashi" });
    expect(result.state.completedSegmentIds).toEqual(targetIds);
    expect(result.stopReason).toBe("goal");
    expect(result.unusedPips).toBe(5);
  });

  it("round trips fresh, mid-run and completed product saves with strict seeded restore", () => {
    const seed = "00000000000000000000000000000004";
    const fresh = createGame(DEFAULT_GAME_CONFIG, seed, network);
    expect(restoreGame(serializeGame(fresh), network, {
      expectedConfig: DEFAULT_GAME_CONFIG,
      requireSeededRolls: true,
    })).toEqual(fresh);

    let state = fresh;
    let midRun: ItemGameState | undefined;
    while (state.status === "playing" && state.turn < 5_000) {
      state = playTurn(state, network).state;
      if (!midRun && state.turn >= 10) midRun = state;
    }
    expect(midRun).toBeDefined();
    expect(state.status).toBe("completed");
    for (const saved of [midRun!, state]) {
      const restored = restoreGame(serializeGame(saved), network, {
        expectedConfig: DEFAULT_GAME_CONFIG,
        requireSeededRolls: true,
      });
      expect(restored).toEqual(saved);
      if (!isItemSave(restored)) throw new Error("Expected item save");
      if (saved.status === "playing") expect(playTurn(restored, network)).toEqual(playTurn(saved, network));
    }
  });

  it("rejects the historical v3 save even on its source data, retaining provenance", async () => {
    expect(oldSaveProvenance.config).toEqual(LEGACY_CAPITAL_REGION_CONFIG);
    expect(oldSaveProvenance.turns).toBe(3);
    expect(createHash("sha256").update(readFileSync(
      fileURLToPath(new URL("../e2e/fixtures/old-capital-region-save.json", import.meta.url)),
    )).digest("hex")).toBe(oldSaveProvenance.fixtureFileSha256);
    expect(JSON.parse(oldSave).dataVersion).toBe(oldSaveProvenance.bundleDataVersion);
    expect(data.manifest.ok).toBe(true);

    const archived = await loadBundle("old-edition");
    expect(archived.network.dataVersion).toBe(oldSaveProvenance.bundleDataVersion);
    expect(createHash("sha256").update(oldSave).digest("hex")).toBe(oldSaveProvenance.saveSha256);
    expect(Object.fromEntries(
      Object.entries(archived.payloads).map(([file, payload]) => [file, createHash("sha256").update(payload).digest("hex")]),
    )).toEqual(oldSaveProvenance.bundleSha256);
    expect(() => restoreGame(oldSave, archived.network, {
      expectedConfig: LEGACY_CAPITAL_REGION_CONFIG,
      requireSeededRolls: true,
    })).toThrowError(expect.objectContaining({ code: "UNSUPPORTED_SAVE_VERSION" }));
    if (data.manifest.ok) expect(data.manifest.value.dataVersion).not.toBe(oldSaveProvenance.bundleDataVersion);
    expect(() => restoreGame(oldSave, network, {
      expectedConfig: DEFAULT_GAME_CONFIG,
    })).toThrowError(expect.objectContaining({ code: "UNSUPPORTED_SAVE_VERSION" }));
  });

  it("rejects current-data saves made under the old rules", () => {
    const currentWithOldRules = createClassicGame(LEGACY_CAPITAL_REGION_CONFIG, "old-rules-current-data", network);
    expect(() => restoreGame(serializeGame(currentWithOldRules), network, {
      expectedConfig: DEFAULT_GAME_CONFIG,
    })).toThrowError(expect.objectContaining({ code: "CONFIG_MISMATCH" }));
  });

  it("rejects the immutable pre-S11 classic v4 save without discarding its bytes", () => {
    const historical = readFileSync(fileURLToPath(new URL("../e2e/fixtures/historical-classic-before-clear-save.json", import.meta.url)), "utf8");
    expect(createHash("sha256").update(historical).digest("hex")).toBe("4017bf7c9647638fa606c20508cd511474adcda6972f519668093780544d3e6e");
    expect(() => restoreGame(historical, network, { expectedConfig: DEFAULT_GAME_CONFIG, requireSeededRolls: true }))
      .toThrowError(expect.objectContaining({ code: "DATA_VERSION_MISMATCH" }));
    const historicalDataVersion = (JSON.parse(historical) as { dataVersion: string }).dataVersion;
    const historicalNetwork = { ...network, dataVersion: historicalDataVersion };
    expect(() => restoreGame(historical, historicalNetwork, { expectedConfig: DEFAULT_GAME_CONFIG, requireSeededRolls: true }))
      .toThrowError(expect.objectContaining({ code: "RULES_VERSION_MISMATCH" }));
    expect(() => restoreGame(historical, historicalNetwork, { expectedConfig: CLASSIC_GAME_CONFIG, requireSeededRolls: true }))
      .toThrowError(expect.objectContaining({ code: "RULES_VERSION_MISMATCH" }));
    const storage = memoryStorage(historical);
    expect(readSave(storage, network, DEFAULT_GAME_CONFIG)).toEqual({ kind: "invalid", problem: "data-version" });
    expect(storage.value).toBe(historical);
  });

  it("retains rejected old-save bytes across repeated reads", () => {
    const storage = memoryStorage(oldSave);
    expect(readSave(storage, network, DEFAULT_GAME_CONFIG)).toEqual({ kind: "invalid", problem: "unsupported-version" });
    expect(readSave(storage, network, DEFAULT_GAME_CONFIG)).toEqual({ kind: "invalid", problem: "unsupported-version" });
    expect(storage.value).toBe(oldSave);
  });

  it("matches the regenerated v4 source, resumed, and next-turn save bytes", () => {
    expect(createHash("sha256").update(preEditionSave).digest("hex")).toBe(editionSaveCompatibility.sourceSha256);

    const resumed = restoreGame(preEditionSave, network, {
      expectedConfig: DEFAULT_GAME_CONFIG,
      requireSeededRolls: true,
    });
    const resumedSave = serializeGame(resumed);
    expect(createHash("sha256").update(resumedSave).digest("hex")).toBe(editionSaveCompatibility.resumedSaveSha256);

    if (!isItemSave(resumed)) throw new Error("Expected item save");
    const nextTurnSave = serializeGame(playTurn(resumed, network).state);
    expect(createHash("sha256").update(nextTurnSave).digest("hex")).toBe(editionSaveCompatibility.nextTurnSaveSha256);
  });
});
