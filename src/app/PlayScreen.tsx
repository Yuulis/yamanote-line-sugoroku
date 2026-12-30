import { ArrivalBanner, TurnMomentHost } from "../features/game/components/TurnMomentHost";
import { DiceTumble } from "../features/game/components/DiceTumble";
import { GamePanel } from "../features/game/components/GamePanel";
import { RulesDialog } from "../features/game/components/RulesDialog";
import { ToastHost } from "../features/game/components/ToastHost";
import type { GamePlay } from "../features/game/gamePlay";
import type { useGameSettings } from "../features/game/useGameSettings";
import type { PlayScreenModel } from "./usePlayScreen";

type PanelProps = React.ComponentProps<typeof GamePanel>;

interface PlayScreenProps extends Pick<PanelProps,
  "network" | "presentation" | "display" | "lines" | "requiredCount" | "onNewGame" | "onShowTitle"> {
  readonly play: GamePlay;
  readonly screen: PlayScreenModel;
  readonly settings: ReturnType<typeof useGameSettings>;
  readonly reducedMotion: boolean;
  readonly confirmOpen: boolean;
  readonly timeLimit?: React.ReactNode;
  readonly rulesModel: React.ComponentProps<typeof RulesDialog>["model"];
}

/** The panel, the staged moments over the map, the toasts and the rules of a running game. */
export function PlayScreen({
  play, screen, network, presentation, display, lines, requiredCount, reducedMotion, confirmOpen, rulesModel, timeLimit, onNewGame, onShowTitle,
  settings: { settings: { speedId, follow, presentationLevel }, selectSpeed, selectPresentation, toggleFollow },
}: PlayScreenProps): React.JSX.Element {
  const {
    session, turnDisplay, panelShown, rulesOpen, rulesRequest, openRules, closeRules, turnMomentTargets, publicationState,
    firstTurnNoticeForPanel, firstPlayGuide, handleNoticeAnnounced, handleMilestoneAnnouncementCommit, setItemDialogOpen,
    guardedRoll, guardedEditItemDraft, guardedAdjustItemRoll, guardedDiscardItem, skip,
    diceModel, arrivalModel, lottery, pickup, visibleToasts,
  } = screen;
  return (
    <>
      {session && turnDisplay && panelShown && (
        <GamePanel
          key={session.sessionId}
          session={session}
          turnDisplay={turnDisplay}
          milestoneLedger={publicationState}
          turnMomentTargets={turnMomentTargets}
          network={network}
          presentation={presentation}
          display={display}
          lines={lines}
          requiredCount={requiredCount}
          saveStatus={play.saveStatus}
          follow={follow}
          speedId={speedId}
          presentationLevel={presentationLevel}
          reducedMotion={reducedMotion}
          confirmationOpen={confirmOpen}
          rulesOpen={rulesOpen}
          firstTurnNoticeAnnouncement={firstTurnNoticeForPanel}
          hintCandidateKey={firstPlayGuide.currentCandidate?.key ?? null}
          hintCard={firstPlayGuide.card}
          hintAnnouncement={firstPlayGuide.announcement}
          onHintShown={firstPlayGuide.onCardShown}
          onHintStatusAcknowledged={firstPlayGuide.onStatusAcknowledged}
          onHintClose={firstPlayGuide.closeCurrent}
          onHintDisable={firstPlayGuide.disableHints}
          onNoticeAnnounced={handleNoticeAnnounced}
          onMilestoneAnnouncementCommit={handleMilestoneAnnouncementCommit}
          onOpenRules={openRules}
          onRoll={guardedRoll}
          onEditItemDraft={guardedEditItemDraft}
          onAdjustItemRoll={guardedAdjustItemRoll}
          onDiscardItem={guardedDiscardItem}
          onSkip={skip}
          onToggleFollow={toggleFollow}
          onSelectSpeed={selectSpeed}
          onSelectPresentation={selectPresentation}
          onNewGame={onNewGame}
          onShowTitle={onShowTitle}
          onItemDialogOpenChange={setItemDialogOpen}
          timeLimit={timeLimit}
        />
      )}
      {session && turnDisplay && panelShown && (diceModel || arrivalModel || lottery || pickup) && (
        <TurnMomentHost onTap={skip} lottery={lottery} pickup={pickup}>
          {diceModel ? <DiceTumble model={diceModel} /> : arrivalModel && <ArrivalBanner model={arrivalModel} />}
        </TurnMomentHost>
      )}
      <ToastHost toasts={visibleToasts} reducedMotion={reducedMotion} />
      {rulesOpen && rulesRequest && (
        <RulesDialog
          model={rulesModel}
          sectionId={rulesRequest.sectionId}
          returnFocus={rulesRequest.returnFocus}
          getFallbackFocus={rulesRequest.getFallbackFocus}
          onClose={closeRules}
        />
      )}
    </>
  );
}
