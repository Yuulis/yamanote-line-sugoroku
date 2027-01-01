import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listFailures, loadRailwayData, type RailwayData } from "../data/loaders";
import { readGoalChoice, readStartChoice, writeGoalChoice, writeStartChoice } from "../features/editions/goalChoice";
import { editionForGoal, goalFrom, selectedGoal } from "../features/editions/registry";
import type { Edition, EditionId, EditionRegistry, GoalId } from "../features/editions/types";
import { getBrowserStorage } from "../features/game/store/browserStorage";
import { focusedTitleTrigger, TitleScreen, type TitleTrigger } from "../features/game/components/TitleScreen";
import { reloadPage } from "./reloadPage";
import { networkSource } from "../features/game/networkFromData";
import { buildRulesGuide } from "../features/game/rulesGuide";
import { roomServerUrl } from "../features/multiplayer/loadMultiplayer";
import { RailwayMap } from "../features/map/RailwayMap";
import { DataErrorBanner } from "./DataErrorBanner";
import { GameApp } from "./GameApp";
import { trackException } from "../features/analytics/analytics";
import type { StationId } from "../types/network";

interface EditionAppProps {
  edition: Edition;
  editions: EditionRegistry;
  onEditionChange: (id: EditionId) => void;
  focusPicker: boolean;
  onPickerFocusRestored: () => void;
}

function noop(): void {}

const SLOW_LOAD_NOTICE_MS = 3_000;
const LOAD_TIMEOUT_MS = 20_000;
const LOAD_TIMEOUT_REASON = "データの読み込みがタイムアウトしました";

export function EditionApp({
  edition: baseEdition,
  editions,
  onEditionChange,
  focusPicker,
  onPickerFocusRestored,
}: EditionAppProps): React.JSX.Element {
  const [goalId, setGoalId] = useState<GoalId | null>(() => readGoalChoice(getBrowserStorage(), baseEdition.id));
  /** What a room plays for. The choice for playing alone stays as it is. */
  const [roomGoalId, setRoomGoalId] = useState<GoalId | null>(null);
  const [startId, setStartId] = useState<StationId | null>(() => readStartChoice(getBrowserStorage(), baseEdition.id));
  const goal = selectedGoal(baseEdition, roomGoalId ?? goalId);
  const edition = useMemo(() => editionForGoal(baseEdition, goal && goalFrom(goal, startId)), [baseEdition, goal, startId]);
  const changeGoal = useCallback((id: GoalId): void => {
    setGoalId(id);
    writeGoalChoice(getBrowserStorage(), baseEdition.id, id);
  }, [baseEdition.id]);
  const changeStart = useCallback((id: StationId): void => {
    setStartId(id);
    writeStartChoice(getBrowserStorage(), baseEdition.id, id);
  }, [baseEdition.id]);
  const [data, setData] = useState<RailwayData | null>(null);
  const [slowLoading, setSlowLoading] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [loadingRulesOpen, setLoadingRulesOpen] = useState(false);
  const [initialTitleFocus, setInitialTitleFocus] = useState<TitleTrigger | undefined>();
  const [titleTicket, setTitleTicket] = useState<HTMLElement | null>(null);
  const reportedFailures = useRef<string>("");
  useEffect(() => {
    const controller = new AbortController();
    let finished = false;
    const slowTimer = window.setTimeout(() => {
      if (!finished) setSlowLoading(true);
    }, SLOW_LOAD_NOTICE_MS);
    const timeoutTimer = window.setTimeout(() => {
      if (finished) return;
      finished = true;
      window.clearTimeout(slowTimer);
      window.clearTimeout(timeoutTimer);
      controller.abort();
      // The loaded or failed title replaces this one, and focus would go with it.
      setInitialTitleFocus(focusedTitleTrigger());
      setTimedOut(true);
    }, LOAD_TIMEOUT_MS);
    setData(null);
    setSlowLoading(false);
    setTimedOut(false);
    setLoadingRulesOpen(false);
    setInitialTitleFocus(undefined);
    loadRailwayData(edition.dataBaseUrl, undefined, { signal: controller.signal }).then((loaded) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(slowTimer);
      window.clearTimeout(timeoutTimer);
      setInitialTitleFocus(focusedTitleTrigger());
      setData(loaded);
    });
    return () => {
      finished = true;
      window.clearTimeout(slowTimer);
      window.clearTimeout(timeoutTimer);
      controller.abort();
    };
    // Every goal of an edition plays on the same data, so choosing one loads nothing.
  }, [baseEdition]);

  useEffect(() => {
    if (!data) return;
    const failures = listFailures(data);
    const key = failures.map(({ file }) => file).sort().join(",");
    if (key === reportedFailures.current) return;
    reportedFailures.current = key;
    for (const failure of failures) trackException(`data_load_${failure.file}`, !data.stations.ok || !data.services.ok);
  }, [data]);

  const networks = useMemo(() => data ? networkSource(data, baseEdition.expectedStationCounts) : null, [data, baseEdition]);
  const networkResult = useMemo(() => networks?.(edition.config) ?? null, [networks, edition]);
  // Without a loaded network there is no target count or display names; the model keeps its generic wording.
  const rulesModel = useMemo(() => buildRulesGuide(edition.config, { play: roomServerUrl() === null ? "alone" : "either" }), [edition.config]);
  const onLoadingRulesViewChange = useCallback((open: boolean): void => {
    if (!open && loadingRulesOpen && (networkResult || timedOut)) setInitialTitleFocus("rules-trigger");
    setLoadingRulesOpen(open);
  }, [loadingRulesOpen, networkResult, timedOut]);
  const onInitialTitleFocusApplied = useCallback((): void => {
    setInitialTitleFocus(undefined);
  }, []);
  const pickerProps = {
    editions,
    editionId: edition.id,
    onEditionChange,
    focusPicker,
    onPickerFocusRestored,
    goals: baseEdition.goals,
    goalId: edition.goalId,
    onGoalChange: changeGoal,
    starts: edition.goalStarts,
    startId: edition.config.startStationId,
    onStartChange: changeStart,
  };

  if (timedOut && !(editions.length === 1 && loadingRulesOpen)) {
    return <TitleScreen
      manifest={null}
      network={null}
      display={edition.display}
      saveLookup={null}
      unavailableReason={LOAD_TIMEOUT_REASON}
      notice={null}
      rulesModel={rulesModel}
      initialTitleFocus={initialTitleFocus}
      onInitialTitleFocusApplied={onInitialTitleFocusApplied}
      onReload={reloadPage}
      onRulesViewChange={editions.length === 1 ? onLoadingRulesViewChange : undefined}
      {...pickerProps}
      onNewGame={noop}
      onResume={noop}
      onDeleteSave={noop}
    />;
  }

  if (!data || (editions.length === 1 && loadingRulesOpen)) {
    const loadingTitle = <TitleScreen
      manifest={null}
      network={null}
      display={edition.display}
      saveLookup={null}
      unavailableReason={null}
      notice={null}
      loading
      slowLoading={slowLoading}
      rulesModel={rulesModel}
      onRulesViewChange={editions.length === 1 ? onLoadingRulesViewChange : undefined}
      {...pickerProps}
      onNewGame={noop}
      onResume={noop}
      onDeleteSave={noop}
    />;
    return loadingTitle;
  }

  if (!networkResult?.ok) {
    const reason = networkResult?.reason ?? "必要なデータを読み込めませんでした";
    return <>
      <RailwayMap
        data={data}
        mode="title"
        targetServiceId={edition.config.targetServiceId}
        startStationId={edition.config.startStationId}
        titleTicket={titleTicket}
      />
      <TitleScreen
        manifest={data.manifest.ok ? data.manifest.value : null}
        network={null}
        display={edition.display}
        saveLookup={null}
        unavailableReason={reason}
        onReload={reloadPage}
        notice={null}
        rulesModel={rulesModel}
        initialTitleFocus={initialTitleFocus}
        onInitialTitleFocusApplied={onInitialTitleFocusApplied}
        onTicketChange={setTitleTicket}
        {...pickerProps}
        onNewGame={noop}
        onResume={noop}
        onDeleteSave={noop}
      />
      <DataErrorBanner failures={listFailures(data)} />
    </>;
  }

  return <>
    <GameApp
      data={data}
      network={networkResult.network}
      networks={networks ?? undefined}
      edition={edition}
      onRoomGoal={setRoomGoalId}
      picker={pickerProps}
      initialTitleFocus={initialTitleFocus}
    />
    <DataErrorBanner failures={listFailures(data)} />
  </>;
}
