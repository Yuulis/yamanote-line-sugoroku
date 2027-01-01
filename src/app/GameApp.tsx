import type { Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RailwayData } from "../data/loaders";
import { buildGeometryIndex } from "../features/game/animation/movePath";
import { ClearScreen } from "../features/game/components/ClearScreen";
import { ConfirmDialog } from "../features/game/components/ConfirmDialog";
import { tearTicket } from "../features/game/components/ticketTear";
import { TitleScreen, type TitleTrigger } from "../features/game/components/TitleScreen";
import { type RailwayNetwork, isItemSave, platformPosition } from "../features/game/engine";
import type { NetworkSource } from "../features/game/networkFromData";
import { createGoalModel, goalMapBadge } from "../features/game/goalModel";
import { recordsIdForGoal } from "../features/editions/goalIds";
import { goalTrackOf, loopServiceId } from "../features/editions/registry";
import type { Edition, EditionGoal, EditionId, EditionRegistry, GoalId, GoalStart } from "../features/editions/types";
import { deriveCoverage } from "../features/records/coverage";
import { personalBest, personalBestKey } from "../features/records/playerRecords";
import { usePlayerRecords } from "../features/records/usePlayerRecords";
import { getBrowserStorage } from "../features/game/store/browserStorage";
import { useGameApp } from "../features/game/useGameApp";
import { useGameAnalytics } from "../features/game/useGameAnalytics";
import { usePublishedClearResult } from "../features/game/usePublishedClearResult";
import { useGameSettings } from "../features/game/useGameSettings";
import { usePrefersReducedMotion } from "../features/game/usePrefersReducedMotion";
import { ItemEventNotice } from "../features/game/components/ItemEventNotice";
import type { GamePlay } from "../features/game/gamePlay";
import { createPresentationResolver } from "../features/game/presentationResolver";
import { directionLabel, mainStationName, serviceName, stationName } from "../features/game/presentation";
import { buildRulesGuide, type RulesGuidePlay } from "../features/game/rulesGuide";
import { type RailwayMapMode, RailwayMap } from "../features/map/RailwayMap";
import { recentre } from "../features/map/railwayMapCamera";
import { CC_BY_LICENSE_NAME, CC_BY_URL } from "../features/map/attribution";
import type { GameConfig, GameState, LineMetadata, StationId } from "../types/network";
import type { SaveLookup } from "../features/game/store/persistence";
import { hasGameProgress } from "../features/game/gameSession";
import { overwriteProgressText } from "../features/game/resumePresentation";
import { PlayScreen } from "./PlayScreen";
import { useMultiplayer } from "./useMultiplayer";
import { type TurnMomentBoundary, usePlayScreen } from "./usePlayScreen";

interface GameAppProps {
  data: RailwayData;
  network: RailwayNetwork;
  /** For the other goals, which a room can play for. */
  networks?: NetworkSource;
  edition: Edition;
  /** A room plays for this goal; null once it is left. */
  onRoomGoal?: (id: GoalId | null) => void;
  picker: {
    editions: EditionRegistry;
    editionId: EditionId;
    onEditionChange: (id: EditionId) => void;
    focusPicker: boolean;
    onPickerFocusRestored: () => void;
    goals?: readonly EditionGoal[];
    goalId?: GoalId;
    onGoalChange?: (id: GoalId) => void;
    starts?: readonly GoalStart[];
    startId?: StationId;
    onStartChange?: (id: StationId) => void;
  };
  /** One-shot title focus carried from the title shown during edition loading. */
  initialTitleFocus?: TitleTrigger;
  /** Narrow input seam for mounted publication-boundary tests; production leaves it unset. */
  turnMomentBoundary?: TurnMomentBoundary;
}

type PendingConfirm = { kind: "new-game"; message: string } | { kind: "delete-save" } | { kind: "leave-room" } | { kind: "alone" } | null;

const NO_SAVE_KEYS: readonly string[] = [];
const NO_CONFIGS: readonly GameConfig[] = [];
const NO_LINES: readonly LineMetadata[] = [];
const NO_STATIONS: readonly string[] = [];
function noop(): void {}

/** Title, play and clear screens over one persistent map. */
export function GameApp({ data, network, networks, edition, onRoomGoal, picker, turnMomentBoundary, initialTitleFocus }: GameAppProps): React.JSX.Element {
  const [pendingInitialTitleFocus, setPendingInitialTitleFocus] = useState(initialTitleFocus);
  const consumeInitialTitleFocus = useCallback((): void => setPendingInitialTitleFocus(undefined), []);
  const storage = useMemo(getBrowserStorage, []);
  const uiPresentation = data.manifest.ok ? data.manifest.value.uiPresentation : undefined;
  const presentation = useMemo(
    () => createPresentationResolver(network, uiPresentation),
    // Names come from the data alone: a goal only adds segments to the network, and the map stays as it is.
    [data, uiPresentation],
  );
  const config = edition.config;
  const settings = useGameSettings(storage);
  const goal = useMemo(
    () => createGoalModel(edition.config, network, presentation),
    [edition.config, network, presentation],
  );
  const goalTrack = useMemo(() => goalTrackOf(edition), [edition]);
  const loopCompletedCount = goal.kind === "loop" ? goal.completedCount : undefined;
  const otherSaveKeys = useMemo(
    () => edition.goals?.map(({ saveKey }) => saveKey).filter((key) => key !== edition.saveKey) ?? NO_SAVE_KEYS,
    [edition.goals, edition.saveKey],
  );
  const otherConfigs = useMemo(
    () => edition.goalStarts?.map((start) => start.config).filter((other) => other !== config) ?? NO_CONFIGS,
    [edition.goalStarts, config],
  );
  const app = useGameApp(network, storage, config, edition.saveKey, {
    settings: settings.settings, completedCount: loopCompletedCount, goalId: edition.goalId,
  }, otherSaveKeys, otherConfigs);
  const recordsKey = personalBestKey(recordsIdForGoal(edition.id, edition.goalId), config.rulesetVersion);
  const committedGame = app.state.screen === "game" ? app.state.session.game
    : app.saveLookup?.kind === "valid" ? app.saveLookup.game : null;
  const playerRecords = usePlayerRecords(storage, recordsKey, committedGame, network, presentation);
  const reducedMotion = usePrefersReducedMotion();
  const [confirm, setConfirm] = useState<PendingConfirm>(null);
  const [titleTicket, setTitleTicket] = useState<HTMLElement | null>(null);
  const [ticketTearing, setTicketTearing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sharedMap, setSharedMap] = useState<MapLibreMap | null>(null);

  const geometry = useMemo(
    () => buildGeometryIndex(data.geometry.ok ? data.geometry.value : undefined),
    [data],
  );
  const session = app.state.screen === "game" ? app.state.session : null;
  const game = session?.game ?? null;
  const titleSave: SaveLookup | null = app.saveLookup?.kind === "valid"
    ? { kind: "valid", game: isItemSave(app.saveLookup.game)
      ? { ...app.saveLookup.game, movementHistory: [] } : app.saveLookup.game }
    : app.saveLookup;
  /** Leaving the title for a game; the game itself starts at once, under the torn halves. */
  const leaveTitle = useCallback(() => {
    if (titleTicket && !reducedMotion) setTicketTearing(tearTicket(titleTicket, () => setTicketTearing(false)));
  }, [titleTicket, reducedMotion]);
  const { onGoalChange, onStartChange } = picker;
  const resumeSaved = useCallback((saved: GameState) => {
    leaveTitle();
    // The rules and the next new game speak of the start of the game on screen.
    if (saved.config.startStationId !== config.startStationId) onStartChange?.(saved.config.startStationId);
    app.resume(app.saveLookup?.kind === "valid" ? app.saveLookup.game : saved);
  }, [app.resume, app.saveLookup, leaveTitle, config.startStationId, onStartChange]);
  const { newGame, saveLookup, showTitle: showTitleScreen } = app;
  const startNewGame = useCallback(() => {
    leaveTitle();
    setConfirm(null);
    setNotice(null);
    newGame();
  }, [leaveTitle, newGame]);

  const requestNewGame = useCallback(() => {
    const saved = saveLookup?.kind === "valid" ? saveLookup.game : null;
    const current = game ?? saved;
    if (current?.status === "playing" && hasGameProgress(current)) {
      const message = game
        ? "今のゲームの進行は上書きされ、記録にも残りません。"
        : `保存中のゲーム（${overwriteProgressText(current)}）は上書きされます。記録にも残りません。`;
      setConfirm({ kind: "new-game", message });
      return;
    }
    startNewGame();
  }, [saveLookup, game, startNewGame]);

  const deleteSaveConfirmed = () => {
    setConfirm(null);
    setNotice(app.removeSave() ? "セーブデータを削除しました。" : "セーブデータを削除できませんでした。");
  };

  const { showTitle: showSoloTitle } = app;
  const soloPlaying = app.state.screen === "game";
  const { goals } = edition;
  const networkFor = useCallback((goalId: GoalId): RailwayNetwork => {
    const wanted = goals?.find(({ id }) => id === goalId);
    const result = wanted && networks?.(wanted.config);
    return result?.ok ? result.network : network;
  }, [goals, networks, network]);
  const multiplayer = useMultiplayer({
    dataVersion: network.dataVersion, networkFor, storage, onGoal: onRoomGoal ?? noop,
    onOpen: () => {
      setNotice(null);
      // An invitation can arrive at any time. A question about a save would now be about another goal's.
      setConfirm(null);
      // A game is saved after every turn.
      if (soloPlaying) showSoloTitle();
    },
    onLoadFailed: () => setNotice("みんなで遊ぶ画面を読み込めませんでした。通信の状態を確かめて、ページを再読み込みしてください。"),
    onEnterGame: leaveTitle,
  });
  const { room, close: closeRoom, cancelOpening } = multiplayer;
  const racing = multiplayer.playing && room !== null;
  // In a race nothing is saved on the device; alone, only the title speaks of rooms.
  const guidePlay: RulesGuidePlay = multiplayer.entry ? "together" : multiplayer.together && !session ? "either" : "alone";
  const rulesModel = useMemo(() => buildRulesGuide(edition.config, {
    targetSegmentCount: goal.requiredCount,
    targetServiceName: goal.kind === "coverage" ? goal.copy.name
      : serviceName(network, edition.config.targetServiceId, presentation),
    targetLinesName: goal.copy.linesName,
    sectionLineNames: goal.sectionLineNames,
    startStationName: mainStationName(network, edition.config.startStationId, presentation),
    targetDirectionLabel: goal.kind === "coverage" ? undefined
      : directionLabel(network, edition.config.targetServiceId, edition.config.targetDirection),
    play: guidePlay,
  }), [edition.config, network, presentation, goal, guidePlay]);
  const shownSession = racing ? room.play.session : session;
  const play: GamePlay = racing ? room.play : { ...app, session };
  const confirmOpen = confirm !== null;
  const goalStationName = mainStationName(network, config.startStationId, presentation);
  const stationLabel = useCallback((stationId: string) => stationName(network, stationId, presentation), [network, presentation]);
  const race = racing && multiplayer.module && room.board && room.game && room.room && room.playerId !== null
    ? { module: multiplayer.module, board: room.board, game: room.game, players: room.racers, ownId: room.playerId } : null;
  const sessionId = shownSession?.sessionId ?? null;
  const news = useMemo(() => {
    if (!race || sessionId === null) return undefined;
    const { module, board, players, ownId } = race;
    return module.newsToasts(module.rivalNews(board, { players, ownId, goal, goalStationName }), sessionId);
  }, [race?.module, race?.board, race?.players, race?.ownId, sessionId, goal, goalStationName]);
  const announcements = useMemo(() => race && room && sessionId !== null ? race.module.presenceToasts(room.presenceNews, sessionId) : undefined,
    [race?.module, room?.presenceNews, sessionId]);
  const screen = usePlayScreen({
    news, announcements, oneToastAtATime: racing,
    play, network, geometry, goal, presentation, settings, reducedMotion, storage,
    records: racing ? null : playerRecords.records,
    confirmOpen, ticketTearing, turnMomentBoundary,
    gameOver: racing && room.game?.step === "over" && !room.stepDue && shownSession?.game.turn === room.game.turn,
  });
  const { turnDisplay, resetNoticeAnnouncement } = screen;
  const { goalStationId, adjustmentCandidates } = screen.map;
  const bubbleStationIds = useMemo(() => adjustmentCandidates?.length ? adjustmentCandidates.map(({ stationId }) => stationId)
    : goalStationId ? [goalStationId] : NO_STATIONS, [adjustmentCandidates, goalStationId]);
  const raceModule = race?.module;
  const raceStep = race?.game.step;
  const answerBy = room?.answerBy ?? null;
  const cutOff = racing && room.status !== "online" && room.failure === null;
  const timeLimit = useMemo(() => raceModule && raceStep && (
    <raceModule.DecisionClock answerBy={answerBy} step={raceStep} onLeave={cutOff ? () => setConfirm({ kind: "leave-room" }) : null} />
  ), [raceModule, raceStep, answerBy, cutOff]);
  const { stopFollowing, resumeFollowing } = settings;
  const ownId = race?.ownId;
  const ownPosition = useRef<[number, number] | null>(null);
  const { livePosition, progress } = screen.map;
  useEffect(() => { ownPosition.current = progress.currentPosition ?? null; });
  const locate = useCallback(({ playerId, stationId, serviceId }: { playerId: number; stationId: string; serviceId: string }) => {
    // The board may still hold the station from before the turn on screen.
    const own = playerId === ownId ? livePosition.get() ?? ownPosition.current : null;
    const position = own ?? platformPosition(network, serviceId, stationId) ?? network.stationsById.get(stationId)?.coordinates;
    if (!sharedMap || !position) return;
    if (playerId === ownId) resumeFollowing();
    else stopFollowing();
    recentre(sharedMap, position, reducedMotion, true);
  }, [network, sharedMap, ownId, livePosition, reducedMotion, resumeFollowing, stopFollowing]);
  /** The clear of a lone player, or the result of a race. */
  const { showClear } = screen;
  const leaveRoom = useCallback(() => {
    setConfirm(null);
    setPendingInitialTitleFocus("together-trigger");
    closeRoom();
  }, [closeRoom]);
  // The room can end while the question is open.
  const askingInVain = (confirm?.kind === "leave-room" || confirm?.kind === "alone") && !racing;
  useEffect(() => { if (askingInVain) setConfirm(null); }, [askingInVain]);
  const alone = race !== null && race.module.isAlone(race.players, race.ownId);
  // Without a line the server cannot end the game, only the player can leave it.
  const canFinish = alone && room?.status === "online";
  const requestLeaveRoom = useCallback(() => setConfirm({ kind: canFinish ? "alone" : "leave-room" }), [canFinish]);
  // Ask once, when the turn has been shown; the menu leads to the same question.
  const askedAlone = useRef<number | null>(null);
  const askAlone = canFinish && !showClear && race.game.step === "choose" && screen.turnShown && room?.stepDue === false;
  // Not the session, which a broken line replaces.
  const raceStartedAt = race?.game.startedAt ?? null;
  useEffect(() => {
    if (!askAlone || askedAlone.current === raceStartedAt) return;
    askedAlone.current = raceStartedAt;
    setConfirm({ kind: "alone" });
  }, [askAlone, raceStartedAt]);
  const raceView = race?.game;
  const result = useMemo(() => showClear && raceModule && raceView && ownId !== undefined
    ? raceModule.raceResult(raceView, ownId, goal, edition.display) : null,
  [showClear, raceModule, raceView, ownId, goal, edition.display]);
  const showTitle = useCallback(() => {
    setNotice(null);
    resetNoticeAnnouncement();
    showTitleScreen();
  }, [showTitleScreen, resetNoticeAnnouncement]);

  useGameAnalytics({ session, goal, goalId: edition.goalId, clearVisible: showClear && !racing, presentation });
  const railwayCredit = useMemo(() => {
    if (!data.manifest.ok) return null;
    const { attribution, license } = data.manifest.value.source;
    return {
      source: attribution,
      licenseName: license,
      licenseUrl: license === CC_BY_LICENSE_NAME ? CC_BY_URL : null,
    };
  }, [data.manifest]);
  const publishedClear = usePublishedClearResult({
    sessionId,
    game: showClear && shownSession && (!racing || result) ? shownSession.game : null,
    network, geometry, presentation, display: edition.display, railwayCredit, reducedMotion, copy: result?.copy,
  });
  const receipt = personalBest(playerRecords.records, recordsKey).lastClear;
  const clearRecorded = publishedClear !== null && !racing && receipt?.seed === publishedClear.game.rngSeed;
  const clearRecord = useMemo(() => clearRecorded && receipt ? {
    receipt, kept: playerRecords.kept,
    coverage: deriveCoverage(playerRecords.records.segmentIds, network, presentation),
  } : undefined, [clearRecorded, receipt, playerRecords, network, presentation]);
  const goalRecords = useMemo(() => edition.goals?.map(({ id, label, config: goalConfig }) => ({
    label, bestKey: personalBestKey(recordsIdForGoal(edition.id, id), goalConfig.rulesetVersion),
  })), [edition.goals, edition.id]);
  const titleRecords = useMemo(() => ({ controls: playerRecords, bestKey: recordsKey, goals: goalRecords, network, presentation }),
    [playerRecords, recordsKey, goalRecords, network, presentation]);
  const changeGoal = useCallback((id: GoalId) => {
    cancelOpening();
    // The notice is about the save of the goal it was shown under.
    setNotice(null);
    onGoalChange?.(id);
  }, [onGoalChange, cancelOpening]);
  const goalBadge = useMemo(() => goalMapBadge(goal), [goal]);
  const clearCardRef = useRef<HTMLElement | null>(null);
  const mapMode: RailwayMapMode = !shownSession ? "title" : showClear ? "clear" : "game";
  return (
    <>
      {multiplayer.host}
      {multiplayer.module && room && multiplayer.entry && !racing && (
        <multiplayer.module.RoomScreen
          key={multiplayer.entry.kind === "invited" ? multiplayer.entry.code : multiplayer.entry.kind}
          room={room}
          entry={multiplayer.entry}
          storage={storage}
          display={edition.display}
          goalFeat={goal.copy.feat}
          rulesModel={rulesModel}
          onTicketChange={setTitleTicket}
          onMenu={multiplayer.showMenu}
          onClose={leaveRoom}
        />
      )}
      {app.state.screen === "title" && !multiplayer.ready && (
        <TitleScreen
          manifest={data.manifest.ok ? data.manifest.value : null}
          network={network}
          goal={goal}
          presentation={presentation}
          display={edition.display}
          rulesModel={rulesModel}
          records={titleRecords}
          {...picker}
          onGoalChange={changeGoal}
          saveLookup={titleSave}
          unavailableReason={null}
          notice={notice}
          focusOnMount={app.state.lastSessionId > 0}
          initialTitleFocus={pendingInitialTitleFocus}
          onInitialTitleFocusApplied={consumeInitialTitleFocus}
          onNewGame={() => { cancelOpening(); requestNewGame(); }}
          together={multiplayer.together}
          onResume={(saved) => { cancelOpening(); resumeSaved(saved); }}
          onDeleteSave={() => setConfirm({ kind: "delete-save" })}
          onTicketChange={setTitleTicket}
        />
      )}
      <PlayScreen
        play={play}
        screen={screen}
        network={network}
        presentation={presentation}
        display={edition.display}
        lines={data.services.ok ? data.services.value.lines : NO_LINES}
        requiredCount={goal.requiredCount}
        settings={settings}
        reducedMotion={reducedMotion}
        confirmOpen={confirmOpen}
        rulesModel={rulesModel}
        timeLimit={timeLimit}
        onNewGame={racing ? undefined : requestNewGame}
        onShowTitle={racing ? requestLeaveRoom : showTitle}
      />
      {multiplayer.module && racing && <multiplayer.module.LineNotice reconnecting={cutOff} />}
      {race && room && !showClear && (
        <race.module.RaceBoard
          key={sessionId}
          game={race.game}
          board={race.board}
          players={race.players}
          ownId={race.ownId}
          answered={room.answered}
          answerBy={room.answerBy}
          turnShown={screen.turnShown && !room.stepDue}
          goal={goal}
          goalStationName={goalStationName}
          stationName={stationLabel}
          onLocate={locate}
          storage={storage}
          presenceNews={room.presenceNews}
          onBack={room.back}
        />
      )}
      {race && !showClear && (
        <race.module.RivalPieces
          map={sharedMap}
          board={race.board}
          ownId={race.ownId}
          players={race.players}
          own={{
            ...screen.movement,
            stationId: screen.movement.riding ? null : turnDisplay?.progress.stationId ?? null,
            position: turnDisplay?.progress.position ?? null,
          }}
          network={network}
          geometry={geometry}
          stationName={stationLabel}
          bubbleStationIds={bubbleStationIds}
        />
      )}
      {confirm?.kind === "leave-room" && racing && !showClear && (
        <ConfirmDialog
          title="ルームを抜けますか？"
          message="ゲームは残りの人で続きます。抜けると、この席には戻れません。"
          confirmLabel="抜ける"
          onConfirm={leaveRoom}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm?.kind === "alone" && racing && !showClear && (
        <ConfirmDialog
          title="ほかの人が全員抜けました"
          message="このまま1人で最後まで進めるか、ここで終わって結果を見るかを選べます。"
          confirmLabel="ここで終わる"
          cancelLabel="1人で続ける"
          onConfirm={() => {
            setConfirm(canFinish ? null : { kind: "leave-room" });
            room.finish();
          }}
          onCancel={() => { setConfirm(null); room.back(); }}
        />
      )}
      {showClear && turnDisplay && publishedClear && (
        <ClearScreen
          key={publishedClear.generation}
          game={publishedClear.game}
          result={publishedClear.result}
          historyRows={publishedClear.historyRows}
          replayStore={publishedClear.replayStore}
          routeImage={publishedClear.routeImage}
          onImageDownloadStarted={publishedClear.markRouteImageDownloadStarted}
          reducedMotion={reducedMotion}
          itemNotice={!racing && turnDisplay.itemView && turnDisplay.itemNoticePublished ? <ItemEventNotice
            lastMove={turnDisplay.itemNoticeMove} turn={turnDisplay.turn} network={network} presentation={presentation}
          /> : undefined}
          record={clearRecord}
          completionAnnouncement={result ? `${result.title}。${result.summary}` : turnDisplay.clearAnnouncement}
          network={network}
          presentation={presentation}
          collection={turnDisplay.collection}
          saveStatus={app.saveStatus}
          shared={race && result && room?.room ? {
            title: result.title,
            detail: <>{result.rows.length}人中・{race.game.turn}ターン<span>{result.decided ? "で決着" : "で終了"}</span></>,
            summary: result.summary,
            standings: <race.module.RaceStandings result={result} requiredCount={goal.requiredCount} />,
            coveredSections: result.own.coveredSections,
            requiredCount: goal.requiredCount,
            again: { possible: room.status === "online", note: race.module.againNote(room.room, race.ownId, room.failure) },
          } : undefined}
          onPlayAgain={racing ? room.again : startNewGame}
          onShowTitle={racing ? leaveRoom : showTitle}
          cardRef={clearCardRef}
        />
      )}
      {confirm?.kind === "new-game" && (
        <ConfirmDialog
          title="新しく始めますか？"
          message={confirm.message}
          confirmLabel="新しく始める"
          onConfirm={startNewGame}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm?.kind === "delete-save" && (
        <ConfirmDialog
          title="セーブデータの削除"
          message="セーブデータを削除しますか？この操作は取り消せません。"
          confirmLabel="削除する"
          onConfirm={deleteSaveConfirmed}
          onCancel={() => setConfirm(null)}
        />
      )}
      <RailwayMap
        data={data}
        mode={mapMode}
        targetServiceId={loopServiceId(edition)}
        goalTrack={goalTrack}
        goalBadge={goalBadge}
        startStationId={edition.config.startStationId}
        titleTicket={titleTicket}
        presentation={presentation}
        {...screen.map}
        onSharedMap={racing ? setSharedMap : undefined}
        inert={!shownSession || showClear}
        clearRoute={publishedClear?.result.route ?? null}
        clearRouteKey={publishedClear?.generation}
        clearCardRef={clearCardRef}
        clearReplayStore={publishedClear?.replayStore}
      />
    </>
  );
}
