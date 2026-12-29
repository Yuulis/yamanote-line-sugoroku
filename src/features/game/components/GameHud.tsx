import { useCallback, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { ItemPolicy } from "../../../types/network";
import type { SaveWriteResult } from "../store/persistence";
import type { LineBadgeModel } from "../lineBadge";
import type { EffectChipModel } from "../hudPresentation";
import type { MilestoneFlash } from "../progressMilestones";
import type { CollectionProgress } from "../collectionProgress";
import type { RouteRailModel } from "../routeRail";
import { stationNameLayout } from "../hudText";
import { TARGET_PROXIMITY_COPY, type TargetProximity } from "../targetProximity";
import { setTargetRef, type TurnMomentTargetRef } from "./TurnMomentHost";
import { EffectChips } from "./EffectChips";
import { HudNumbers } from "./HudNumbers";
import { HudStrip } from "./HudStrip";
import { RouteRail } from "./RouteRail";
import { isSaveWarning, SaveWarning } from "./SaveStatusLine";
import { TargetProgressBar } from "./TargetProgressBar";
import { type GoalCopy, LOOP_GOAL_COPY } from "../goalCopy";

export const SKIP_LABEL = "演出をスキップ";

/** Goal guidance once every target section is done; it takes the place of the distance to the target line. */
export interface HudGoalGuidance {
  readonly stationName: string;
  /** Full sentence for assistive technology. */
  readonly text: string;
}

export interface GameHudProps {
  /** Phones and short landscape: a small panel, with changing notices floating above it. */
  compact?: boolean;
  /** 「前のターン」: a row of the desktop panel, a pill above the compact one. */
  turnResult?: ReactNode;
  inventory?: ReactNode;
  /** The chosen, not yet used item. */
  stagedItem?: ReactNode;
  /** Log and menu. */
  disclosures?: ReactNode;
  /** The compact menu is open and covers the floating notices. */
  floatsCovered?: boolean;
  title: string;
  subtitle: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  station: string;
  ride: string;
  lineBadge: LineBadgeModel;
  direction: string;
  rail?: RouteRailModel | null;
  turn: number;
  completed: number;
  required: number;
  proximity?: TargetProximity | null;
  collection?: CollectionProgress;
  milestoneFlash?: MilestoneFlash | null;
  goalGuidance?: HudGoalGuidance | null;
  saveStatus: SaveWriteResult | null;
  saveStatusMessage: string;
  canRoll: boolean;
  canSkip: boolean;
  animating: boolean;
  /** The next ride is being drawn. */
  drawing?: boolean;
  draftSelected: boolean;
  /** The staged item moves the player without a die, so the button does not promise a roll. */
  draftSkipsDie?: boolean;
  /** The own choice is made, but not everybody else's. */
  awaitingOthers?: boolean;
  rollButtonRef: RefObject<HTMLButtonElement | null>;
  onRoll: () => void;
  onSkip: () => void;
  effects: readonly EffectChipModel[];
  /** A revealed adjustment decision closes any open effect-chip card. */
  decisionOpen?: boolean;
  /** The game's item policy: effect chip cards show its turn counts, like the rules guide. */
  policy?: ItemPolicy;
  /** Optional animation targets; measured only, they add no elements and change no markup. */
  rideTargetRef?: TurnMomentTargetRef;
  directionTargetRef?: TurnMomentTargetRef;
  /** Words of the goal in play. */
  goalCopy?: GoalCopy;
}

function DiceIcon(): React.JSX.Element {
  return (
    <svg className="game-panel__roll-icon" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <g transform="rotate(-10 32 32)">
        <rect x="6" y="6" width="52" height="52" rx="12" fill="currentColor" />
        <circle className="game-panel__roll-pip" cx="19" cy="19" r="6.2" />
        <circle className="game-panel__roll-pip" cx="45" cy="45" r="6.2" />
      </g>
    </svg>
  );
}

function rollLabel(awaitingOthers: boolean, animating: boolean, drawing: boolean, draftSelected: boolean, draftSkipsDie: boolean): ReactNode {
  if (awaitingOthers) return "ほかの人待ち…";
  if (animating) return "移動中…";
  if (drawing) return "抽選中…";
  if (!draftSelected) return "サイコロを振る";
  return <><span className="game-panel__roll-line">この内容で</span><span className="game-panel__roll-line">{draftSkipsDie ? "移動する" : "サイコロを振る"}</span></>;
}

function StationName({ name }: { name: string }): React.JSX.Element {
  const { lines, units } = stationNameLayout(name);
  return (
    <dd className={`hud-station${lines.length > 1 ? " hud-station--two-lines" : ""}`} data-stat="station" title={name}
      style={{ "--station-units": units } as CSSProperties}>
      {lines.length > 1 ? lines.map((line) => <span className="hud-station__line" key={line}>{line}</span>) : name}
    </dd>
  );
}

function DistanceToTarget({ proximity, label }: { proximity: TargetProximity; label: string }): React.JSX.Element {
  return (
    <div className="hud-hero__target">
      <dt>{label}</dt>
      <dd className={`hud-pill${proximity.trend ? ` hud-pill--${proximity.trend}` : ""}`} data-stat="proximity">
        {TARGET_PROXIMITY_COPY.countPrefix}{proximity.hops}{TARGET_PROXIMITY_COPY.stationSuffix}
        {/* The fill alone shows the trend (user decision 2026-12-23); the words stay for assistive technology. */}
        {proximity.trend && <span className="visually-hidden">{TARGET_PROXIMITY_COPY[proximity.trend]}</span>}
      </dd>
    </div>
  );
}

function GoalTarget({ guidance }: { guidance: HudGoalGuidance }): React.JSX.Element {
  return (
    <div className="hud-hero__target">
      <dt aria-hidden="true">あとは</dt>
      <dd className="hud-pill hud-pill--closer" data-stat="goal-guidance" title={guidance.text}>
        <span aria-hidden="true">{guidance.stationName}へ</span><span className="visually-hidden">{guidance.text}</span>
      </dd>
    </div>
  );
}

export function GameHud({
  compact = false, turnResult, inventory, stagedItem, disclosures, floatsCovered = false,
  title, subtitle, headingRef,
  station, ride, lineBadge, direction, rail = null, turn, completed, required, proximity = null, collection, milestoneFlash = null, goalGuidance = null,
  saveStatus, saveStatusMessage,
  canRoll, canSkip, animating, drawing = false, draftSelected, draftSkipsDie = false, awaitingOthers = false, rollButtonRef, onRoll, onSkip, effects, decisionOpen = false, policy,
  rideTargetRef, directionTargetRef, goalCopy = LOOP_GOAL_COPY,
}: GameHudProps): React.JSX.Element {
  const rideRef = useCallback((element: HTMLElement | null): void => setTargetRef(rideTargetRef, element), [rideTargetRef]);
  const directionRef = useCallback((element: HTMLElement | null): void => setTargetRef(directionTargetRef, element), [directionTargetRef]);
  const chips = <EffectChips models={effects} policy={policy} decisionOpen={decisionOpen} />;
  const saveWarning = isSaveWarning(saveStatus) && <SaveWarning message={saveStatusMessage} compact={compact} />;
  return (
    <>
      <h1 ref={headingRef} className="game-panel__title visually-hidden" tabIndex={-1}>{title}</h1>
      <p className="game-panel__subtitle visually-hidden">{subtitle}</p>
      <HudStrip ride={ride} direction={direction} lineBadge={lineBadge} rideRef={rideRef} directionRef={directionRef} />
      <div className="game-panel__body">
        {!compact && <RouteRail model={rail} color={lineBadge.color} />}
        <dl className="hud-hero">
          <div className="hud-hero__station"><dt className="visually-hidden">現在駅</dt><StationName name={station} /></div>
          {goalGuidance ? <GoalTarget guidance={goalGuidance} /> : proximity && <DistanceToTarget proximity={proximity} label={goalCopy.distanceLabel} />}
          <div className="hud-hero__progress">
            <dt>{compact ? "踏破" : "踏破した区間"}</dt>
            <dd className="hud-hero__count" data-stat="progress" title={`${completed}/${required}`}>
              {completed}<span className="hud-hero__required"><span className="hud-hero__slash">/</span>{required}</span>
            </dd>
            <dd className="hud-hero__bar">
              <TargetProgressBar completed={completed} required={required} label={goalCopy.progressLabel} milestoneFlash={milestoneFlash} />
            </dd>
          </div>
        </dl>
        <div className="game-panel__actions">
          <button
            ref={rollButtonRef}
            type="button"
            className={`game-panel__roll button-cta${draftSelected ? " game-panel__roll--draft" : ""}`}
            onClick={() => { if (canRoll) onRoll(); }}
            aria-disabled={!canRoll}
          >
            <DiceIcon /><span className="game-panel__roll-label">{rollLabel(awaitingOthers, animating, drawing, draftSelected, draftSkipsDie)}</span>
          </button>
          <button type="button" className="game-panel__skip" aria-label={SKIP_LABEL} onClick={onSkip} disabled={!canSkip}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M5 6l7 6-7 6zM13 6l6 6-6 6zM20.5 6v12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>スキップ</span>
          </button>
        </div>
        <div className="game-panel__lower">
          {inventory}
          {!compact && <>
            {stagedItem}
            {chips}
            <div className="game-panel__records">
              {turnResult}
              {collection && <HudNumbers turn={turn} collection={collection} />}
            </div>
            {saveWarning}
          </>}
          {disclosures}
        </div>
      </div>
      {/* Outside the panel's box, so nothing that comes and goes moves the dice; always mounted for its observers. */}
      <div className={`hud-floats${floatsCovered ? " hud-floats--covered" : ""}`}>
        {compact && <>
          {turnResult}
          {saveWarning}
          {stagedItem}
          {chips}
        </>}
      </div>
    </>
  );
}
