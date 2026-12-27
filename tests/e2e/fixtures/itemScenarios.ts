import type { ItemGameState } from "../../../src/types/network";
import { createItemGame, playItemTurn, resolveItemDiscard, type RailwayNetwork } from "../../../src/features/game/engine";
import { ITEM_GAME_CONFIG } from "../../../src/features/game/gameConfig";

// 128-bit hex seeds whose replay reaches the scenario with no active items, choosing the new pickup on overflow.
// `turn` is the completed base; the scenario's own event happens on the next turn. All pins were searched again for
// tokyo-suburban-items-4 (60% drops, twelve beneficial kinds). Most hold no other ticket that would open the
// after-roll dialog, so the scenario's own dialog is the only one.
// - adjust: raw 2 on turn 8. adjust-wide: all three ±tickets, a raw 4+ and an untruncated +3 ride beyond face 6.
// - discard-adjust: an adjustable ticket before a full-inventory decision.
// - double-adjust: a double and a ±1 ticket; stays playing after a doubled turn on the fixture and real datasets.
// - direction: usable on both datasets. adjust-harmful: a -1 ride that suspends 山手線 while boarding another line.
// - reroll: the only ticket held, first die 1, second die 3. reroll-wide: a reroll beside ±1 and ±2 on a raw 3.
// - transfer-guide: a plain ride boards another line at 品川, the guided one boards 山手線.
// - previous-result: turn 2 took two target segments and drew a line; no dialog opens in the next turns, one of
//   which takes target segments again (fixture data only).
// - local: the next stop, 新宿, has two services to draw from.
export const ITEM_SCENARIOS = {
  double: { seed: "000000000000000000000000000023e8", turn: 2 },
  "double-adjust": { seed: "00000000000000000000000000000004", turn: 4 },
  "rapid-long": { seed: "0000000000000000000000000000007b", turn: 1 },
  rapid: { seed: "00000000000000000000000000000408", turn: 2 },
  "route-rapid-pickup": { seed: "00000000000000000000000000029be1", turn: 2 },
  delay: { seed: "00000000000000000000000000005a6c", turn: 4 },
  adjust: { seed: "000000000000000000000000000003be", turn: 7 },
  "adjust-lottery": { seed: "00000000000000000000000000071924", turn: 4 },
  "adjust-toast": { seed: "0000000000000000000000000000c36a", turn: 7 },
  "adjust-harmful": { seed: "0000000000000000000000000000ce90", turn: 1 },
  "adjust-wide": { seed: "000000000000000000000000000001c1", turn: 4 },
  oversleep: { seed: "00000000000000000000000000003902", turn: 11 },
  "oversleep-pickup": { seed: "0000000000000000000000000000004c", turn: 8 },
  discard: { seed: "00000000000000000000000000004260", turn: 9 },
  "discard-adjust": { seed: "0000000000000000000000000000b5ce", turn: 6 },
  certificate: { seed: "00000000000000000000000000022abb", turn: 5 },
  deadhead: { seed: "00000000000000000000000000001916", turn: 5 },
  route: { seed: "000000000000000000000000000274a7", turn: 2 },
  "previous-result": { seed: "00000000000000000000000000000b7e", turn: 2 },
  direction: { seed: "0000000000000000000000000001665a", turn: 8 },
  reroll: { seed: "0000000000000000000000000000003b", turn: 1 },
  "reroll-wide": { seed: "000000000000000000000000000024a0", turn: 6 },
  "transfer-guide": { seed: "00000000000000000000000000000032", turn: 2 },
  local: { seed: "000000000000000000000000000000d9", turn: 3 },
} as const;
export type ItemScenario = keyof typeof ITEM_SCENARIOS;

/**
 * The scenario's game before its first turn, with an empty inventory. route-rapid-pickup's first turn retains a
 * pickup, so its start is the empty-inventory variant of that fixture (#71 first-pickup flight).
 */
export function itemScenarioStart(name: ItemScenario, network: RailwayNetwork): ItemGameState {
  return createItemGame(ITEM_GAME_CONFIG, ITEM_SCENARIOS[name].seed, network);
}

/** Build a legitimate save by replaying the pinned fixture seed. */
export function itemScenario(name: ItemScenario, network: RailwayNetwork): ItemGameState {
  const { seed, turn } = ITEM_SCENARIOS[name];
  let game = createItemGame(ITEM_GAME_CONFIG, seed, network);
  while (game.turn < turn) {
    game = playItemTurn(game, {}, network).state;
    if (game.pending?.kind === "discard") game = resolveItemDiscard(game, game.pending.item.id).state;
  }
  return game;
}
