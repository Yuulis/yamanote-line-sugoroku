/** Random but legal players, reproducible from a number. */
import {
  beginItemTurn, isGameEngineError, type ItemGameState, type ItemTurnCommand, type PreRollItemCommand, type RailwayNetwork,
} from "../../src/features/game/engine";
import { rollDecisionOptions } from "../../src/features/game/itemRollAdjust";
import type { Decision } from "../../src/features/multiplayer/gameProtocol";
import type { ItemRollDecision } from "../../src/types/network";
import type { Match } from "../src/match";
import { gameNetwork } from "../src/network";

/** Small deterministic generator, so that a failing game can be replayed. */
export function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

function isLegal(state: ItemGameState, command: ItemTurnCommand, network: RailwayNetwork): boolean {
  try {
    beginItemTurn(state, command, network);
    return true;
  } catch (error) {
    if (isGameEngineError(error)) return false;
    throw error;
  }
}

function randomCommand(state: ItemGameState, random: () => number, network: RailwayNetwork): ItemTurnCommand {
  const item = state.inventory[Math.floor(random() * (state.inventory.length + 1))];
  if (!item) return { items: [] };
  const services = network.servicesByStation.get(state.currentStationId)!;
  const choice = {
    kind: item.kind, instanceId: item.id,
    ...(item.kind === "route-ticket" ? { serviceId: services[Math.floor(random() * services.length)]! } : {}),
    ...(item.kind === "direction-ticket" ? { direction: random() < 0.5 ? 1 : -1 } : {}),
  } as PreRollItemCommand;
  return isLegal(state, { items: [choice] }, network) ? { items: [choice] } : { items: [] };
}

export function randomDecision(match: Match, id: number, random: () => number): Decision {
  const { state } = match.players.find((player) => player.id === id)!;
  const { turn } = match;
  if (match.step === "choose") return { type: "choose", turn, command: randomCommand(state, random, gameNetwork(match.goal)) };
  if (match.step === "adjust") {
    const { adjustments, rerollInstanceId } = rollDecisionOptions(state);
    const options: (ItemRollDecision | null)[] = [null, ...adjustments];
    if (rerollInstanceId !== null) options.push({ instanceId: rerollInstanceId, reroll: true });
    return { type: "adjust", turn, decision: options[Math.floor(random() * options.length)]! };
  }
  if (state.pending?.kind !== "discard") throw new Error("nothing to discard");
  return { type: "discard", turn, instanceId: state.pending.candidates[Math.floor(random() * 4)]!.id };
}
