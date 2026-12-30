import type { GameSummary } from "./gameSummary";

/** The words of a result that is not a lone player's clear. They replace 「クリア！」 wherever it would stand. */
export interface ResultCopy {
  /** Head of the card and of the picture. */
  readonly title: string;
  /** Small line above the title in the picture. */
  readonly headline: string | null;
  /** The two lines of the round mark in the picture. */
  readonly mark: { readonly label: string; readonly value: string };
  /** What the station of the last arrival is called in the picture; null when it is the goal. */
  readonly finishWord: string | null;
  readonly shareText: (summary: GameSummary) => string;
}
