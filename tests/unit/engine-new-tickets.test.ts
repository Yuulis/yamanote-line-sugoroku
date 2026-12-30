import { describe, expect, it } from "vitest";
import {
  beginItemTurn, buildRailwayNetwork, createItemGame, drawWeightedIndex, finishItemTurn, playItemTurn,
  resolveItemDiscard, restoreGame, rollDie, serializeGame, targetSegmentIds,
} from "../../src/features/game/engine";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import type { BeneficialItemKind, ItemGameState, ItemPolicy, ItemRollDecision, ItemTurnCommand } from "../../src/types/network";
import { M_LINE, M_LOOP, M_START, multiConfig, multiServiceInput } from "./fixtures/multiService";

const network = buildRailwayNetwork(multiServiceInput());

function game(seed = "tickets", policy: Partial<ItemPolicy> = {}): ItemGameState {
  return createItemGame({ ...multiConfig(), rulesetVersion: "test-tickets",
    serviceLottery: { kindWeights: { local: 1, rapid: 1 }, target: { kind: "share", numerator: 1, denominator: 2 } },
    itemPolicy: { ...ITEM_GAME_CONFIG.itemPolicy!, dropChancePerMille: 0, ...policy },
  }, seed, network);
}
function holding(state: ItemGameState, ...kinds: BeneficialItemKind[]): ItemGameState {
  return { ...state, inventory: kinds.map((kind, index) => ({ id: `item-${index + 1}`, kind })) };
}
function use(kind: "local" | "transfer-guide", instanceId = "item-1"): ItemTurnCommand {
  return { items: [{ kind, instanceId }] };
}
const reroll = (instanceId = "item-1"): ItemRollDecision => ({ instanceId, reroll: true });
const invalidState = expect.objectContaining({ code: "INVALID_STATE" });

describe("各停券 (local)", () => {
  it("rides exactly one stop without drawing a die and spends the ticket", () => {
    const state = { ...holding(game(), "local"), currentStationId: "x", currentServiceId: M_LINE };
    const result = beginItemTurn(state, use("local"), network);
    expect(result.state.pending).toBeNull();
    expect(result.record).toMatchObject({ kind: "local", movementMode: "local", fromStationId: "x", toStationId: "b",
      resolvedRide: { serviceId: M_LINE, direction: 1 }, traversedSegmentIds: ["m-line:x:b"],
      rawRoll: null, effectiveFace: null, adjustment: null, pips: 1, physicalHops: 1, stopReason: "roll" });
    expect(result.record).not.toHaveProperty("reroll");
    expect(result.state).toMatchObject({ turn: 1, currentStationId: "b", inventory: [] });
    // The arrival lottery is the first draw of the turn: no die came before it.
    const services = result.record!.landingSnapshot!.services;
    const drawn = drawWeightedIndex(state.rngState, services.map(({ weight }) => weight));
    expect(result.record!.landing!.serviceId).toBe(services[drawn.index]!.serviceId);
  });

  it("clears the game on the last stop, without a lottery or a pickup", () => {
    const base = holding(game("clear", { dropChancePerMille: 1000 }), "local");
    const state = { ...base, currentStationId: "e", completedSegmentIds: targetSegmentIds(base.config, network).slice(0, -1) };
    const result = playItemTurn(state, { command: use("local") }, network);
    expect(result.state).toMatchObject({ status: "completed", currentStationId: M_START, itemRngState: state.itemRngState });
    expect(result.record).toMatchObject({ stopReason: "goal", landing: null });
  });

  it("picks up at the arrival station like any other turn", () => {
    const state = holding(game("pickup", { dropChancePerMille: 1000, harmfulChancePercent: 0 }), "local", "double", "rapid");
    const result = playItemTurn(state, { command: use("local") }, network);
    expect(result.state.inventory).toHaveLength(3);
    expect(result.record?.itemEvents.map(({ type }) => type)).toEqual(["consumed", "pickup-retained"]);
  });

  it("is refused on a delayed or oversleep turn and never takes a roll decision", () => {
    const state = holding(game(), "local", "reroll");
    expect(() => beginItemTurn({ ...state, effects: { ...state.effects, delayDueTurns: [1] } }, use("local"), network)).toThrowError(invalidState);
    expect(() => beginItemTurn({ ...state, effects: { ...state.effects, oversleepPending: true } }, use("local"), network)).toThrowError(invalidState);
    expect(() => playItemTurn(state, { command: use("local"), adjustment: reroll("item-2") }, network)).toThrowError(invalidState);
  });
});

describe("振り直し券 (reroll)", () => {
  it("moves by the second die of the main stream and keeps the first one on record", () => {
    let changed = 0;
    for (let seed = 0; seed < 20; seed++) {
      // On the line, so no die can finish the short loop.
      const state = { ...holding(game(`reroll-${seed}`), "reroll"), currentStationId: "x", currentServiceId: M_LINE };
      const first = rollDie(state.rngState);
      const second = rollDie(first.nextRngState);
      const result = playItemTurn(state, { adjustment: reroll() }, network);
      expect(result.record).toMatchObject({ kind: "item-ride", rawRoll: first.value, effectiveFace: second.value,
        pips: second.value, adjustment: null, reroll: { instanceId: "item-1", roll: second.value } });
      expect(result.state.inventory).toEqual([]);
      if (first.value !== second.value) changed += 1;
      const services = result.record!.landingSnapshot!.services;
      if (services.length > 1) {
        const drawn = drawWeightedIndex(second.nextRngState, services.map(({ weight }) => weight));
        expect(result.record!.landing!.serviceId).toBe(services[drawn.index]!.serviceId);
      }
    }
    expect(changed).toBeGreaterThan(5);
  });

  it("is the turn's only item and cannot follow a pre-roll item or a forced turn", () => {
    const state = holding(game(), "reroll", "roll-adjust", "double");
    const revealed = beginItemTurn(state, { items: [] }, network).state;
    for (const decision of [reroll("item-2"), reroll("item-9"), { ...reroll(), delta: 1 }, { instanceId: "item-1", delta: 1 },
      { instanceId: "item-1", reroll: false }] as unknown as ItemRollDecision[]) {
      expect(() => finishItemTurn(revealed, decision, network)).toThrowError(invalidState);
    }
    const doubled = beginItemTurn(state, { items: [{ kind: "double", instanceId: "item-3" }] }, network).state;
    expect(() => finishItemTurn(doubled, reroll(), network)).toThrowError(invalidState);
    for (const effects of [{ ...state.effects, delayDueTurns: [1] }, { ...state.effects, oversleepPending: true }]) {
      const forced = beginItemTurn({ ...state, effects }, { items: [] }, network).state;
      expect(() => finishItemTurn(forced, reroll(), network)).toThrowError(invalidState);
    }
  });
});

describe("乗換案内 (transfer-guide)", () => {
  /** x to b is one stop, so an even spread of dice still reaches b or d on the line. */
  function landing(seed: string, effects: Partial<ItemGameState["effects"]> = {}, start = { currentStationId: "x", currentServiceId: M_LINE }) {
    const base = holding(game(seed), "transfer-guide");
    const state = { ...base, ...start, effects: { ...base.effects, ...effects } };
    return { state, result: playItemTurn(state, { command: use("transfer-guide") }, network) };
  }
  const seeds = Array.from({ length: 40 }, (_, index) => `guide-${index}`);

  it("boards the target at every arrival that offers it and draws nothing after the die", () => {
    let arrivals = 0;
    for (const seed of seeds) {
      const { state, result } = landing(seed);
      expect(result.state.inventory).toEqual([]);
      if (!["b", "d"].includes(result.record!.toStationId)) continue;
      arrivals += 1;
      expect(result.record).toMatchObject({ landing: { serviceId: M_LOOP, direction: 1 },
        landingSnapshot: { services: [{ serviceId: M_LOOP, directions: [1] }] } });
      expect(result.state.rngState).toBe(rollDie(state.rngState).nextRngState);
    }
    expect(arrivals).toBeGreaterThan(5);
  });

  it("falls back to the normal lottery where the target is absent, suspended or excluded by a detour", () => {
    const suspended = seeds.map((seed) => landing(seed, { suspensions: [{ serviceId: M_LOOP, expiresTurn: 5 }] }).result.record!);
    const absent = seeds.map((seed) => landing(seed).result.record!).filter(({ toStationId }) => ["y", "z"].includes(toStationId));
    const detour = seeds.map((seed) => landing(seed, { detourPending: true }, { currentStationId: "a", currentServiceId: M_LOOP }).result.record!)
      .filter(({ toStationId }) => ["b", "d"].includes(toStationId));
    for (const records of [suspended, absent, detour]) {
      expect(records.length).toBeGreaterThan(3);
      for (const record of records) expect(record.landing!.serviceId).not.toBe(M_LOOP);
    }
  });

  it("keeps the ride on the target when it is already there", () => {
    const records = seeds.map((seed) => landing(seed, {}, { currentStationId: "a", currentServiceId: M_LOOP }).result.record!);
    expect(records.every(({ landing: next }) => next?.serviceId === M_LOOP)).toBe(true);
    expect(records.some(({ toStationId }) => toStationId === "b")).toBe(true);
  });
});

describe("saves of the new tickets", () => {
  /** Play from real pickups so the whole history can be replayed from its seed. */
  function played(kind: "local" | "reroll" | "transfer-guide", seed: string): { rolled: ItemGameState | null; done: ItemGameState } {
    let state = game(seed, { dropChancePerMille: 1000, harmfulChancePercent: 0, beneficialKinds: [kind], beneficialWeights: [1] });
    let rolled: ItemGameState | null = null;
    for (let turn = 0; turn < 6 && state.status === "playing"; turn++) {
      const held = state.inventory[0];
      const command = held && kind !== "reroll" ? use(kind, held.id) : { items: [] };
      let next = beginItemTurn(state, command, network).state;
      if (next.pending?.kind === "roll") {
        rolled = next;
        next = finishItemTurn(next, held && kind === "reroll" ? reroll(held.id) : null, network).state;
      }
      if (next.pending?.kind === "discard") next = resolveItemDiscard(next, next.pending.item.id).state;
      state = next;
    }
    return { rolled, done: state };
  }
  function restore(text: string, state: ItemGameState, seeded = true): ItemGameState {
    return restoreGame(text, network, { expectedConfig: state.config, requireSeededRolls: seeded }) as ItemGameState;
  }
  function forged(state: ItemGameState, change: (copy: ItemGameState) => void): string {
    const copy = structuredClone(state);
    change(copy);
    return serializeGame(copy);
  }

  it.each(["local", "reroll", "transfer-guide"] as const)("round trips %s turns and a pending roll, and continues identically", (kind) => {
    let used = 0;
    for (let seed = 0; seed < 8; seed++) {
      const { rolled, done } = played(kind, `${kind}-${seed}`);
      for (const state of [rolled, done]) if (state) expect(restore(serializeGame(state), state)).toEqual(state);
      // A six on the short loop finishes the game before the first ticket can be used.
      if (done.movementHistory.some((record) => record.itemEvents.some(({ type }) => type === "consumed"))) used += 1;
      if (done.status === "playing") expect(playItemTurn(restore(serializeGame(done), done), {}, network)).toEqual(playItemTurn(done, {}, network));
    }
    expect(used).toBeGreaterThan(4);
  });

  it("rejects a forged second die and a reroll combined with an adjustment", () => {
    const { done } = played("reroll", "reroll-3");
    const index = done.movementHistory.findIndex((record) => record.kind === "item-ride" && record.reroll !== null);
    const change = (edit: (record: Extract<ItemGameState["movementHistory"][number], { kind: "item-ride" }>) => void) =>
      forged(done, (copy) => { const record = copy.movementHistory[index]!; if (record.kind === "item-ride") edit(record); });
    for (const text of [
      change((record) => { record.reroll = { ...record.reroll!, roll: record.reroll!.roll % 6 + 1 }; }),
      change((record) => { record.reroll = { ...record.reroll!, roll: 7 }; }),
      change((record) => { record.reroll = { ...record.reroll!, instanceId: "item-99" }; }),
      change((record) => { record.adjustment = { instanceId: record.reroll!.instanceId, delta: 1 }; }),
      change((record) => { record.reroll = null; }),
    ]) expect(() => restore(text, done)).toThrowError(expect.objectContaining({ code: expect.stringMatching(/^(INVALID_SAVE|RNG_MISMATCH)$/) as string }));
  });

  it("rejects a local record with a die, two stops or another command", () => {
    const { done } = played("local", "local-1");
    const index = done.movementHistory.findIndex(({ kind }) => kind === "local");
    for (const patch of [{ rawRoll: 3 }, { physicalHops: 2 }, { kind: "item-ride" }, { command: { items: [] } }, { stopReason: "endpoint" }]) {
      const text = forged(done, (copy) => { copy.movementHistory[index] = { ...copy.movementHistory[index]!, ...patch } as never; });
      expect(() => restore(text, done), JSON.stringify(patch)).toThrowError(expect.objectContaining({ code: "INVALID_SAVE" }));
    }
  });

  it("rejects a guided landing that is claimed without the ticket", () => {
    let checked = 0;
    for (let seed = 0; seed < 40 && checked === 0; seed++) {
      const { done } = played("transfer-guide", `forge-${seed}`);
      const last = done.movementHistory.findIndex((record) => record.command.items.length === 0 && (record.landingSnapshot?.services.length ?? 0) > 1);
      if (last < 0) continue;
      checked += 1;
      const text = forged(done, (copy) => {
        const snapshot = copy.movementHistory[last]!.landingSnapshot!;
        copy.movementHistory[last]!.landingSnapshot = { ...snapshot, services: snapshot.services.filter(({ serviceId }) => serviceId === M_LOOP) };
      });
      expect(() => restore(text, done, false)).toThrowError(expect.objectContaining({ code: "INVALID_SAVE" }));
    }
    expect(checked).toBe(1);
  });
});

it("ships the three new tickets at the common weight in the items-4 pool", () => {
  const { beneficialKinds, beneficialWeights, dropChancePerMille, harmfulChancePercent, inventoryCapacity } = ITEM_GAME_CONFIG.itemPolicy!;
  for (const kind of ["reroll", "transfer-guide", "local"] as const) expect(beneficialWeights[beneficialKinds.indexOf(kind)], kind).toBe(6);
  expect(beneficialWeights).toHaveLength(beneficialKinds.length);
  expect({ dropChancePerMille, harmfulChancePercent, inventoryCapacity }).toEqual({ dropChancePerMille: 600, harmfulChancePercent: 30, inventoryCapacity: 3 });
  expect(ITEM_GAME_CONFIG.rulesetVersion).toBe("tokyo-suburban-items-4");
});
