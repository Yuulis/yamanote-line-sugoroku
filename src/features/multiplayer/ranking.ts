import type { RankedPlayer } from "./gameProtocol";

type Result = Omit<RankedPlayer, "rank">;

/** Negative when `left` did better. */
function compare(left: Result, right: Result): number {
  if (left.cleared !== right.cleared) return left.cleared ? -1 : 1;
  if (left.gone !== right.gone) return left.gone ? 1 : -1;
  // Finishers of the same turn are level here, whatever else they covered.
  const sections = left.cleared ? 0 : right.coveredSections - left.coveredSections;
  return sections || left.transfers - right.transfers;
}

/**
 * Finishers come first, the others follow by covered sections; at a draw, fewer
 * transfers win. Whoever left ranks below all who stayed. Results equal in all of it share a rank, and the next rank
 * skips as many places (1, 2, 2, 4).
 */
export function rankPlayers(results: readonly Result[]): RankedPlayer[] {
  return results
    .map((result) => ({ ...result, rank: 1 + results.filter((other) => compare(other, result) < 0).length }))
    .sort((left, right) => left.rank - right.rank);
}
