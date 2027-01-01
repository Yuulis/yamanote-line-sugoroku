import type { GameConfig, ServiceId } from "../../types/network";

export type EditionId = string;

export type DeepReadonly<T> = {
  readonly [Key in keyof T]: DeepReadonly<T[Key]>;
};

/** What the title ticket prints; the rules themselves live in 遊び方. */
export interface EditionTicket {
  readonly start: string;
  readonly goal: string;
  /** Omitted when the goal picker already names it. */
  readonly line?: string;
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

export type GoalId = string;

/** A goal from one of its start stations. Saves and records do not tell the starts of a goal apart. */
export interface GoalStart {
  /** Of the same ruleset as the goal's own, and covering the same lines. */
  readonly config: DeepReadonly<GameConfig>;
  readonly ticket: EditionTicket;
}

/** One way to clear the game, before it belongs to an edition. */
export interface GoalDefinition {
  /** Part of the save and record keys: never rename or reuse one. */
  readonly id: GoalId;
  readonly label: string;
  /** Rough length shown before the player chooses. */
  readonly typicalTurns: number;
  readonly config: DeepReadonly<GameConfig>;
  readonly ticket: EditionTicket;
  /** The stations to choose the start from, the goal's own first; absent when there is only that one. */
  readonly starts?: readonly [GoalStart, ...GoalStart[]];
}

/** A goal of an edition, chosen on the title screen. */
export interface EditionGoal extends GoalDefinition {
  readonly saveKey: string;
}

export interface Edition {
  readonly id: EditionId;
  /** Includes Vite BASE_URL and ends in "/". */
  readonly dataBaseUrl: string;
  readonly config: DeepReadonly<GameConfig>;
  readonly expectedStationCounts: Readonly<Partial<Record<ServiceId, number>>>;
  readonly display: EditionDisplay;
  readonly saveKey: string;
  /** Goals to choose from, the edition's own first; absent when there is only that one. */
  readonly goals?: readonly [EditionGoal, ...EditionGoal[]];
  /** The goal in play (`editionForGoal`); the edition's own when absent. */
  readonly goalId?: GoalId;
  /** `starts` of the goal in play. */
  readonly goalStarts?: readonly GoalStart[];
}

/** The first entry is the initial selection on each page load. */
export type EditionRegistry = readonly [Edition, ...Edition[]];
