import type { RankedPlayer } from "../../src/features/multiplayer/gameProtocol";

/**
 * Finishers come first, the others follow by covered sections. Equal results
 * share a rank and the next rank skips as many places (1, 2, 2, 4).
 */
export function rankPlayers(results: readonly Omit<RankedPlayer, "rank">[]): RankedPlayer[] {
  // Finishers of the same turn are equal, whatever else they covered.
  const score = (result: Omit<RankedPlayer, "rank">) => result.cleared ? Number.POSITIVE_INFINITY : result.coveredSections;
  return results
    .map((result) => ({ ...result, rank: 1 + results.filter((other) => score(other) > score(result)).length }))
    .sort((left, right) => left.rank - right.rank);
}
