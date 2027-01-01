import { describe, expect, it } from "vitest";
import {
  createItemGame, drawIndex, drawItemDrop, drawWeightedIndex, playItemTurn, resolveItemDiscard,
  resolvePendingItemDiscard, seedItemRng,
} from "../../src/features/game/engine";
import { canOversleepOn } from "../../src/features/game/engine/items";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import type { ItemEffectsState, ItemInstance, ItemPolicy } from "../../src/types/network";
import { loadBundle } from "../e2e/fixtures/bundle";
import { deepFreeze } from "./fixtures/yamanote";

const policy = ITEM_GAME_CONFIG.itemPolicy!;
const emptyEffects: ItemEffectsState = { delayDueTurns: [], suspensions: [], detourPending: false, oversleepPending: false };

function stateWithFirstDraw(value: number): string {
  return `sfc32-v1:${value.toString(16).padStart(8, "0")}:00000000:00000000:00000000`;
}

function stateWithFirstZeroAndSecondIndex(index: number): string {
  const counter = (index + 99) >>> 0;
  const firstWord = (-counter) >>> 0;
  return `sfc32-v1:${firstWord.toString(16).padStart(8, "0")}:00000000:00000000:${counter.toString(16).padStart(8, "0")}`;
}

describe("item drop draws", () => {
  it("uses the exact 599/600 drop boundary", () => {
    const yes = drawItemDrop(stateWithFirstDraw(599), 1, policy, [], emptyEffects, ["service"]);
    const no = drawItemDrop(stateWithFirstDraw(600), 1, policy, [], emptyEffects, ["service"]);
    expect(yes.events).toHaveLength(1);
    expect(no.events).toEqual([]);
    expect(no.nextItemRngState).not.toBe(stateWithFirstDraw(600));
  });

  it("uses the exact 29/30 harmful boundary", () => {
    const at29 = drawItemDrop(stateWithFirstZeroAndSecondIndex(29), 1, policy, [], emptyEffects, ["service"]);
    const at30 = drawItemDrop(stateWithFirstZeroAndSecondIndex(30), 1, policy, [], emptyEffects, ["service"]);
    expect(at29.events[0]?.type).toBe("harmful-scheduled");
    expect(at30.events[0]?.type).toBe("pickup-retained");
  });

  it("can draw every configured kind from its ordered pool", () => {
    const found = new Set<string>();
    for (let index = 0; index < 2_000 && found.size < policy.beneficialKinds.length + policy.harmfulKinds.length; index += 1) {
      const result = drawItemDrop(seedItemRng(`pool-${index}`), index + 1, policy, [], emptyEffects, ["service", "other"]);
      const event = result.events[0];
      if (event?.type === "pickup-retained") found.add(event.item.kind);
      if (event?.type === "harmful-scheduled") found.add(event.item);
    }
    expect(found).toEqual(new Set([...policy.beneficialKinds, ...policy.harmfulKinds]));
  });

  it("draws one seeded example from every beneficial weight interval", () => {
    for (const [targetIndex, expectedKind] of policy.beneficialKinds.entries()) {
      let chosenState: string | undefined;
      for (let candidate = 0; candidate < 100_000 && chosenState === undefined; candidate += 1) {
        const state = seedItemRng(`weighted-kind-${candidate}`);
        const drop = drawIndex(state, 1000);
        const harmful = drawIndex(drop.nextRngState, 100);
        if (drop.index >= policy.dropChancePerMille || harmful.index < policy.harmfulChancePercent) continue;
        if (drawWeightedIndex(harmful.nextRngState, policy.beneficialWeights).index === targetIndex) chosenState = state;
      }
      expect(chosenState, `seed for ${expectedKind}`).toBeDefined();
      const result = drawItemDrop(chosenState!, targetIndex + 1, policy, [], emptyEffects, ["service"]);
      expect(result.events).toEqual([{ type: "pickup-retained", item: { id: `item-${targetIndex + 1}`, kind: expectedKind } }]);
    }
  });

  it("keeps equal-weight legacy draws identical to drawIndex(7)", () => {
    const legacyKinds = policy.beneficialKinds.slice(0, 7);
    const legacyPolicy: ItemPolicy = { ...policy, beneficialKinds: legacyKinds, beneficialWeights: [1, 1, 1, 1, 1, 1, 1] };
    let state = "";
    let expected = 0;
    let expectedNext = "";
    for (let candidate = 0; candidate < 10_000 && state === ""; candidate += 1) {
      const seed = seedItemRng(`legacy-weight-${candidate}`);
      const drop = drawIndex(seed, 1000);
      const harmful = drawIndex(drop.nextRngState, 100);
      if (drop.index !== 0 || harmful.index < policy.harmfulChancePercent) continue;
      const kind = drawIndex(harmful.nextRngState, 7);
      state = seed;
      expected = kind.index;
      expectedNext = kind.nextRngState;
    }
    const result = drawItemDrop(state, 1, legacyPolicy, [], emptyEffects, ["service"]);
    expect(result.events).toEqual([{ type: "pickup-retained", item: { id: "item-1", kind: legacyKinds[expected] } }]);
    expect(result.nextItemRngState).toBe(expectedNext);
  });

  it("keeps singleton beneficial pools on the no-kind-draw path", () => {
    const singlePolicy: ItemPolicy = { ...policy, beneficialKinds: ["roll-adjust"], beneficialWeights: [42] };
    const state = stateWithFirstZeroAndSecondIndex(30);
    const drop = drawIndex(state, 1000);
    const harmful = drawIndex(drop.nextRngState, 100);
    const result = drawItemDrop(state, 1, singlePolicy, [], emptyEffects, ["service"]);
    expect(result.events).toEqual([{ type: "pickup-retained", item: { id: "item-1", kind: "roll-adjust" } }]);
    expect(result.nextItemRngState).toBe(harmful.nextRngState);
  });

  it("returns all four discard candidates and honors each valid choice", () => {
    const held: ItemInstance[] = deepFreeze([
      { id: "a", kind: "double" }, { id: "b", kind: "rapid" }, { id: "c", kind: "deadhead" },
    ]);
    const before = JSON.stringify({ held, emptyEffects });
    const fullPolicy: ItemPolicy = { ...policy, beneficialKinds: ["roll-adjust"], beneficialWeights: [1] };
    const pending = drawItemDrop(stateWithFirstZeroAndSecondIndex(30), 4, fullPolicy, held, emptyEffects, ["service"]).pendingDiscard!;
    expect(pending.candidates).toHaveLength(4);
    for (const id of pending.candidates.map((item) => item.id)) {
      const resolved = resolvePendingItemDiscard(pending, held, id);
      expect(resolved.inventory).toHaveLength(3);
      expect(resolved.inventory.some((item) => item.id === id)).toBe(false);
      expect(resolved.events.map((event) => event.type)).toContain("discarded");
    }
    expect(() => resolvePendingItemDiscard(pending, held, "missing")).toThrowError(expect.objectContaining({ code: "INVALID_STATE" }));
    expect(JSON.stringify({ held, emptyEffects })).toBe(before);
  });

  it("consumes duplicate certificates oldest first, one per harmful pickup", () => {
    const certificates: ItemInstance[] = [
      { id: "cert-1", kind: "delay-certificate" }, { id: "cert-2", kind: "delay-certificate" },
    ];
    const harmfulPolicy = { ...policy, harmfulKinds: ["delay"] as const };
    const first = drawItemDrop(stateWithFirstZeroAndSecondIndex(0), 2, harmfulPolicy, certificates, emptyEffects, ["service"]);
    const second = drawItemDrop(stateWithFirstZeroAndSecondIndex(0), 3, harmfulPolicy, first.inventory, first.effects, ["service"]);
    expect(first.events[0]).toMatchObject({ type: "cancelled-by-certificate", certificate: { id: "cert-1" } });
    expect(second.events[0]).toMatchObject({ type: "cancelled-by-certificate", certificate: { id: "cert-2" } });
    expect(second.inventory).toEqual([]);
  });

  it("schedules delay for exactly acquisition turn plus the configured delay", () => {
    const delayPolicy = { ...policy, harmfulKinds: ["delay"] as const };
    const result = drawItemDrop(stateWithFirstZeroAndSecondIndex(0), 12, delayPolicy, [], emptyEffects, ["service"]);
    expect(result.events).toEqual([{ type: "harmful-scheduled", item: "delay", effect: "delay", dueTurn: 15 }]);
    expect(result.effects.delayDueTurns).toEqual([15]);
  });

  it("does not draw a suspension target after certificate cancellation", () => {
    const harmfulPolicy = { ...policy, harmfulKinds: ["suspension", "delay"] as const };
    for (let candidate = 0; candidate < 10_000; candidate += 1) {
      const state = seedItemRng(`cancel-target-${candidate}`);
      const first = drawIndex(state, 1000);
      const harmful = drawIndex(first.nextRngState, 100);
      const kind = drawIndex(harmful.nextRngState, 2);
      if (first.index === 0 && harmful.index < 30 && kind.index === 0) {
        const cancelled = drawItemDrop(state, 5, harmfulPolicy,
          [{ id: "certificate", kind: "delay-certificate" }], emptyEffects, ["a", "b"]);
        expect(cancelled.events[0]?.type).toBe("cancelled-by-certificate");
        expect(cancelled.nextItemRngState).toBe(kind.nextRngState);
        return;
      }
    }
    throw new Error("Could not find a deterministic suspension draw state");
  });

  it("redraws a suspension with no service to hit evenly from the other harmful kinds", () => {
    const drawn = new Map<string, number>();
    let redraws = 0;
    for (let candidate = 0; redraws < 300; candidate += 1) {
      const state = seedItemRng(`blocked-suspension-${candidate}`);
      const drop = drawIndex(state, 1000);
      const harmful = drawIndex(drop.nextRngState, 100);
      const kind = drawIndex(harmful.nextRngState, policy.harmfulKinds.length);
      if (drop.index >= policy.dropChancePerMille || harmful.index >= policy.harmfulChancePercent) continue;
      if (policy.harmfulKinds[kind.index] !== "suspension") continue;
      redraws += 1;
      const result = drawItemDrop(state, 1, policy, [], emptyEffects, []);
      const event = result.events[0];
      if (event?.type !== "harmful-scheduled") throw new Error("Expected a harmful drop");
      drawn.set(event.item, (drawn.get(event.item) ?? 0) + 1);
      expect(result.nextItemRngState).toBe(drawIndex(kind.nextRngState, 3).nextRngState);
    }
    expect([...drawn.keys()].sort()).toEqual(["delay", "detour", "oversleep"]);
    for (const count of drawn.values()) expect(count).toBeGreaterThan(70);
  });

  it("redraws oversleeping where it is not in play, and leaves every other draw alone", () => {
    const drawn = new Map<string, number>();
    for (let candidate = 0; candidate < 3000; candidate += 1) {
      const state = seedItemRng(`no-oversleep-${candidate}`);
      const usual = drawItemDrop(state, 1, policy, [], emptyEffects, ["service"]);
      const awake = drawItemDrop(state, 1, policy, [], emptyEffects, ["service"], false);
      expect(awake.effects.oversleepPending).toBe(false);
      const event = awake.events[0];
      if (!usual.effects.oversleepPending) expect(awake).toEqual(usual);
      else if (event?.type === "harmful-scheduled") drawn.set(event.item, (drawn.get(event.item) ?? 0) + 1);
    }
    expect([...drawn.keys()].sort()).toEqual(["delay", "detour", "suspension"]);
    for (const count of drawn.values()) expect(count).toBeGreaterThan(25);
  });

  it.each([
    ["the only line of a goal", ["a"], "a", false],
    ["another line", ["a"], "b", true],
    ["one of several goal lines", ["a", "b"], "a", true],
    ["any line when the goal is a loop", undefined, "a", true],
  ])("may or may not oversleep on %s", (_case, coverServiceIds, serviceId, expected) => {
    expect(canOversleepOn(coverServiceIds ? { coverServiceIds } : {}, serviceId)).toBe(expected);
  });

  it("drops nothing when suspension is the only harmful kind and has no service to hit", () => {
    const suspensionOnly: ItemPolicy = { ...policy, harmfulKinds: ["suspension"] };
    const held: ItemInstance[] = [{ id: "certificate", kind: "delay-certificate" }];
    const result = drawItemDrop(stateWithFirstZeroAndSecondIndex(0), 1, suspensionOnly, held, emptyEffects, []);
    expect(result).toMatchObject({ events: [], inventory: held, effects: emptyEffects });
  });

  it("never suspends the service the player rides next", async () => {
    const { network } = await loadBundle("real");
    const config = { ...ITEM_GAME_CONFIG, itemPolicy: { ...policy, dropChancePerMille: 1000, harmfulChancePercent: 100 } };
    let suspensions = 0;
    for (let seed = 0; seed < 20; seed += 1) {
      let game = createItemGame(config, `riding-${seed}`, network);
      while (game.status === "playing" && game.turn < 100) {
        game = playItemTurn(game, {}, network).state;
        if (game.pending?.kind === "discard") game = resolveItemDiscard(game, game.pending.item.id).state;
        const stops = network.servicesByStation.get(game.currentStationId)!;
        for (const event of game.movementHistory.at(-1)!.itemEvents) {
          if (event.type !== "harmful-scheduled" || event.effect !== "suspension") continue;
          suspensions += 1;
          expect(event.serviceId).not.toBe(game.currentServiceId);
          expect(stops).toContain(event.serviceId);
        }
      }
    }
    expect(suspensions).toBeGreaterThan(50);
  });
});
