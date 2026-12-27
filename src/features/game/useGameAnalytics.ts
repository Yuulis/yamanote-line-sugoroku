import { useEffect, useRef } from "react";
import { goalParams, progressMilestonesBetween } from "../analytics/gameAnalytics";
import { trackEvent } from "../analytics/analytics";
import type { GameSession } from "./gameSession";
import type { GoalProgress } from "./goalModel";
import { summarizeGame } from "./gameSummary";
import type { PresentationResolver } from "./presentationResolver";

export interface UseGameAnalyticsInput {
  readonly session: GameSession | null;
  /** Only for the loop: its thresholds mean nothing on other goals. */
  readonly completedCount?: GoalProgress["completedCount"];
  readonly goalId?: string;
  readonly clearVisible: boolean;
  readonly presentation: PresentationResolver | undefined;
}

interface ProgressMaximum {
  readonly sessionId: number;
  readonly turn: number;
  readonly segments: number;
}

export function useGameAnalytics({ session, completedCount, goalId, clearVisible, presentation }: UseGameAnalyticsInput): void {
  const progressMaximum = useRef<ProgressMaximum | null>(null);
  const reportedClear = useRef(-1);

  useEffect(() => {
    if (!session) return;

    const observed = {
      sessionId: session.sessionId,
      turn: session.game.turn,
      segments: completedCount?.(session.game.completedSegmentIds) ?? 0,
    };
    const previous = progressMaximum.current;
    if (!previous || previous.sessionId !== observed.sessionId) {
      progressMaximum.current = observed;
      return;
    }

    const maximum = {
      sessionId: observed.sessionId,
      turn: Math.max(previous.turn, observed.turn),
      segments: Math.max(previous.segments, observed.segments),
    };
    progressMaximum.current = maximum;
    for (const milestone of progressMilestonesBetween(previous, maximum)) {
      trackEvent("game_progress", { ...goalParams(goalId), milestone });
    }
  }, [session, completedCount, goalId]);

  useEffect(() => {
    if (!clearVisible || !session || reportedClear.current === session.sessionId) return;
    reportedClear.current = session.sessionId;
    const summary = summarizeGame(session.game, presentation);
    trackEvent("game_clear", { ...goalParams(goalId), turns: summary.turns, moves: summary.moves, transfers: summary.transfers });
  }, [clearVisible, session, presentation, goalId]);
}
