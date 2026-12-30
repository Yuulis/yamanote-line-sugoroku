import { useEffect, useRef } from "react";
import { clearParams, goalParams, progressMilestonesBetween, type ProgressPoint } from "../analytics/gameAnalytics";
import { trackEvent } from "../analytics/analytics";
import type { GameSession } from "./gameSession";
import type { GoalModel } from "./goalModel";
import { summarizeGame } from "./gameSummary";
import type { PresentationResolver } from "./presentationResolver";

export interface UseGameAnalyticsInput {
  readonly session: GameSession | null;
  readonly goal?: Pick<GoalModel, "kind" | "requiredCount" | "completedCount">;
  readonly goalId?: string;
  readonly clearVisible: boolean;
  readonly presentation: PresentationResolver | undefined;
}

interface ProgressMaximum extends ProgressPoint {
  readonly sessionId: number;
}

function progressPoint({ game }: GameSession, goal: UseGameAnalyticsInput["goal"]): ProgressPoint {
  const completed = goal?.completedCount(game.completedSegmentIds) ?? 0;
  return {
    turn: game.turn,
    segments: goal?.kind === "loop" ? completed : 0,
    coverage: goal?.kind === "coverage" ? (completed / goal.requiredCount) * 100 : 0,
  };
}

export function useGameAnalytics({ session, goal, goalId, clearVisible, presentation }: UseGameAnalyticsInput): void {
  const progressMaximum = useRef<ProgressMaximum | null>(null);
  const playedSession = useRef(-1);
  const reportedClear = useRef(-1);

  useEffect(() => {
    if (!session) return;

    const observed = { sessionId: session.sessionId, ...progressPoint(session, goal) };
    const previous = progressMaximum.current;
    if (!previous || previous.sessionId !== observed.sessionId) {
      progressMaximum.current = observed;
      return;
    }

    const maximum = {
      sessionId: observed.sessionId,
      turn: Math.max(previous.turn, observed.turn),
      segments: Math.max(previous.segments, observed.segments),
      coverage: Math.max(previous.coverage, observed.coverage),
    };
    progressMaximum.current = maximum;
    for (const milestone of progressMilestonesBetween(previous, maximum)) {
      trackEvent("game_progress", { ...goalParams(goalId), milestone });
    }
  }, [session, goal, goalId]);

  useEffect(() => {
    if (!session) return;
    if (session.game.status !== "completed") playedSession.current = session.sessionId;
    // Reopening the result of a cleared save starts a session that is
    // already completed; counting it again would skew the averages.
    if (!clearVisible || playedSession.current !== session.sessionId || reportedClear.current === session.sessionId) return;
    reportedClear.current = session.sessionId;
    trackEvent("game_clear", { ...goalParams(goalId), ...clearParams(summarizeGame(session.game, presentation)) });
  }, [clearVisible, session, presentation, goalId]);
}
