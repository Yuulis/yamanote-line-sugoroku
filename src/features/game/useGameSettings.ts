import { useCallback, useEffect, useRef, useState } from "react";
import type { AnimationSpeedId } from "./gameConfig";
import type { GameSettings, PresentationLevel } from "./gameSettings";
import type { SaveWriteResult, StorageLike } from "./store/persistence";
import { readSettings, writeSettings } from "./store/settings";

interface SettingsState {
  readonly preferences: GameSettings;
  readonly followStopped: boolean;
  readonly adjustmentPreviewFollow: boolean | null;
  readonly revision: number;
}

interface GameSettingsControls {
  readonly settings: GameSettings;
  readonly selectSpeed: (speedId: AnimationSpeedId) => void;
  readonly toggleFollow: () => void;
  readonly stopFollowing: () => void;
  readonly resumeFollowing: () => void;
  readonly beginAdjustmentPreview: () => void;
  readonly endAdjustmentPreview: () => void;
  readonly selectPresentation: (level: PresentationLevel) => void;
  readonly writeStatus: "unchanged" | SaveWriteResult;
}

/** Persist explicit preference changes; camera panning only stops follow for this mount. */
export function useGameSettings(storage: StorageLike | null): GameSettingsControls {
  const [state, setState] = useState<SettingsState>(() => ({
    preferences: readSettings(storage).settings,
    followStopped: false,
    adjustmentPreviewFollow: null,
    revision: 0,
  }));
  const [writeStatus, setWriteStatus] = useState<GameSettingsControls["writeStatus"]>("unchanged");
  const attemptedRevision = useRef(0);

  useEffect(() => {
    if (state.revision === attemptedRevision.current) return;
    // Mark attempts, including failures, before writing so effect replay never retries them.
    attemptedRevision.current = state.revision;
    setWriteStatus(writeSettings(storage, state.preferences));
  }, [state.preferences, state.revision, storage]);

  const selectSpeed = useCallback((speedId: AnimationSpeedId): void => {
    setState((previous) => previous.preferences.speedId === speedId ? previous
      : { ...previous, revision: previous.revision + 1, preferences: { ...previous.preferences, speedId } });
  }, []);

  const toggleFollow = useCallback((): void => {
    setState((previous) => ({
      ...previous,
      revision: previous.revision + 1,
      followStopped: false,
      preferences: { ...previous.preferences, follow: previous.followStopped || !previous.preferences.follow },
    }));
  }, []);

  const stopFollowing = useCallback((): void => {
    setState((previous) => {
      if (previous.followStopped || !previous.preferences.follow) return previous;
      return { ...previous, followStopped: true };
    });
  }, []);

  const resumeFollowing = useCallback((): void => {
    setState((previous) => {
      const preferences = previous.preferences.follow
        ? previous.preferences
        : { ...previous.preferences, follow: true };
      const adjustmentPreviewFollow = previous.adjustmentPreviewFollow === null
        ? null
        : true;
      if (!previous.followStopped && preferences === previous.preferences
        && adjustmentPreviewFollow === previous.adjustmentPreviewFollow) return previous;
      return {
        ...previous,
        preferences,
        followStopped: false,
        adjustmentPreviewFollow,
        revision: previous.revision + (previous.preferences.follow ? 0 : 1),
      };
    });
  }, []);

  const beginAdjustmentPreview = useCallback((): void => {
    setState((previous) => {
      if (previous.adjustmentPreviewFollow !== null) return previous;
      return {
        ...previous,
        adjustmentPreviewFollow: previous.preferences.follow && !previous.followStopped,
      };
    });
  }, []);

  const endAdjustmentPreview = useCallback((): void => {
    setState((previous) => {
      if (previous.adjustmentPreviewFollow === null) return previous;
      return {
        ...previous,
        followStopped: previous.preferences.follow && !previous.adjustmentPreviewFollow,
        adjustmentPreviewFollow: null,
      };
    });
  }, []);

  const selectPresentation = useCallback((presentationLevel: PresentationLevel): void => {
    setState((previous) => previous.preferences.presentationLevel === presentationLevel ? previous
      : { ...previous, revision: previous.revision + 1, preferences: { ...previous.preferences, presentationLevel } });
  }, []);

  return {
    settings: state.followStopped ? { ...state.preferences, follow: false } : state.preferences,
    selectSpeed,
    toggleFollow,
    stopFollowing,
    resumeFollowing,
    beginAdjustmentPreview,
    endAdjustmentPreview,
    selectPresentation,
    writeStatus,
  };
}
