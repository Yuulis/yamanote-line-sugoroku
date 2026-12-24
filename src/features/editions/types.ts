import type { GameConfig, ServiceId } from "../../types/network";

export type EditionId = string;

export type DeepReadonly<T> = {
  readonly [Key in keyof T]: DeepReadonly<T[Key]>;
};

/** What the title ticket prints; the rules themselves live in 遊び方. */
export interface EditionTicket {
  readonly start: string;
  readonly goal: string;
  readonly line: string;
  readonly direction: string;
  readonly distance: string;
  /** One or two short lines; phones show the first only. */
  readonly invitation: readonly string[];
}

export interface EditionDisplay {
  readonly title: string;
  readonly subtitle: string;
  readonly documentTitle: string;
  /** Title-screen wordmark showing both title and subtitle; text is shown when absent. */
  readonly logoUrl?: string;
  /** Raster copy of the wordmark for the shared picture, which is drawn on a canvas. */
  readonly logoImageUrl?: string;
  readonly ticket: EditionTicket;
}

export interface Edition {
  readonly id: EditionId;
  /** Includes Vite BASE_URL and ends in "/". */
  readonly dataBaseUrl: string;
  readonly config: DeepReadonly<GameConfig>;
  readonly expectedStationCounts: Readonly<Partial<Record<ServiceId, number>>>;
  readonly display: EditionDisplay;
  readonly saveKey: string;
}

/** The first entry is the initial selection on each page load. */
export type EditionRegistry = readonly [Edition, ...Edition[]];
