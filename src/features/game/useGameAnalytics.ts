import { useEffect, useRef } from "react";
import { progressMilestonesBetween, countCompletedSegments } from "../analytics/gameAnalytics";
import { trackEvent } from "../analytics/analytics";
import type { GameSession } from "./gameSession";
import { summarizeGame } from "./gameSummary";
import type { PresentationResolver } from "./presentationResolver";

export interface UseGameAnalyticsInput {
  readonly session: GameSession | null;
  readonly requiredIds: ReadonlySet<string>;
  readonly clearVisible: boolean;
  readonly presentation: PresentationResolver | undefined;
}

interface ProgressMaximum {
  readonly sessionId: number;
  readonly turn: number;
  readonly segments: number;
}

export function useGameAnalytics({ session, requiredIds, clearVisible, presentation }: UseGameAnalyticsInput): void {
  const progressMaximum = useRef<ProgressMaximum | null>(null);
  const reportedClear = useRef(-1);

  useEffect(() => {
    if (!session) return;

    const observed = {
      sessionId: session.sessionId,
      turn: session.game.turn,
      segments: countCompletedSegments(session.game.completedSegmentIds, requiredIds),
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
      trackEvent("game_progress", { milestone });
    }
  }, [session, requiredIds]);

  useEffect(() => {
    if (!clearVisible || !session || reportedClear.current === session.sessionId) return;
    reportedClear.current = session.sessionId;
    const summary = summarizeGame(session.game, presentation);
    trackEvent("game_clear", { turns: summary.turns, moves: summary.moves, transfers: summary.transfers });
  }, [clearVisible, session, presentation]);
}
