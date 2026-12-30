import type { EditionDisplay } from "../editions/types";
import type { GameSummary } from "./gameSummary";
import { type GoalCopy, LOOP_GOAL_COPY } from "./goalCopy";

export const RESULT_SHARE_HASHTAG = "#山手線すごろく";
export const RESULT_SHARE_SITE_URL = "https://yamanote-line-sugoroku.vercel.app";

export function shareTextOf(headline: string, figures: string): string {
  return [headline, figures, RESULT_SHARE_HASHTAG, RESULT_SHARE_SITE_URL].join("\n");
}

export function buildShareText(
  display: EditionDisplay, summary: GameSummary, copy: Pick<GoalCopy, "shareHeadline"> = LOOP_GOAL_COPY,
): string {
  return shareTextOf(copy.shareHeadline(`${display.title} ${display.subtitle}`),
    `所要ターン数 ${summary.turns}・移動回数 ${summary.moves}・乗換回数 ${summary.transfers}`);
}
