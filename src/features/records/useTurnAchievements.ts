import { useMemo } from "react";
import { isItemSave, type RailwayNetwork, type SavedGameState } from "../game/engine";
import type { PresentationResolver } from "../game/presentationResolver";
import { achievementToasts, type ToastInput } from "../game/toastQueue";
import { achievedByLatestTurn, revealedCondition } from "./achievements";
import { cumulativeRecords, type PlayerRecords } from "./playerRecords";

const NO_TOASTS: readonly ToastInput[] = [];

export interface TurnAchievementsOptions {
  readonly sessionId: number | null;
  readonly game: SavedGameState | null;
  /** Null for a game that is not on record. */
  readonly records: PlayerRecords | null;
  /** The latest turn's result is on screen. */
  readonly published: boolean;
  /** Turn the session was entered with; it was announced when it was played. */
  readonly entryTurn: number;
  readonly network: RailwayNetwork;
  readonly presentation: PresentationResolver;
}

/** Toasts for the achievements the latest turn reached. The clearing turn has none: the clear screen lists them. */
export function useTurnAchievements({
  sessionId, game, records, published, entryTurn, network, presentation,
}: TurnAchievementsOptions): readonly ToastInput[] {
  return useMemo(() => {
    // While an item waits to be discarded, the turn on screen is not part of the history yet.
    if (sessionId === null || !game || !records || !published || game.status !== "playing" || game.turn <= entryTurn
      || (isItemSave(game) && game.pending?.kind === "discard")) return NO_TOASTS;
    const achieved = achievedByLatestTurn(game, cumulativeRecords(records), network, presentation);
    return achieved.length === 0 ? NO_TOASTS : achievementToasts(sessionId, game.turn,
      achieved.map((achievement) => ({ id: achievement.id, name: achievement.name, condition: revealedCondition(achievement) })));
  }, [sessionId, game, records, published, entryTurn, network, presentation]);
}
