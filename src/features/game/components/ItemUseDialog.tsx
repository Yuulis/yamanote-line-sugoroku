import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject, type SyntheticEvent } from "react";
import type { Direction, ItemKind, PreRollItemCommand } from "../../../types/network";
import type { ItemSessionView } from "../itemSession";
import type { RailwayNetwork } from "../engine";
import { type GoalCopy, LOOP_GOAL_COPY } from "../goalCopy";
import { splitLineName } from "../hudText";
import { directionGuidance } from "../itemPresentation";
import { lineBadgeFor, type LineBadgeModel } from "../lineBadge";
import { directionLabel, stationName } from "../presentation";
import type { PresentationResolver } from "../presentationResolver";
import { TARGET_PROXIMITY_COPY } from "../targetProximity";
import { LineBadge } from "./LineBadge";
import { PhraseText } from "./PhraseText";

interface ItemUseDialogProps {
  kind: Extract<ItemKind, "route-ticket" | "direction-ticket">;
  instanceId: string;
  view: ItemSessionView;
  network: RailwayNetwork;
  presentation: PresentationResolver;
  onChoose: (command: PreRollItemCommand) => void;
  onClose: () => void;
  goalCopy?: GoalCopy;
  /** The time left to decide, in a game with others. */
  timeLimit?: ReactNode;
}

type DirectionHint = ItemSessionView["hints"]["direction"];
type DirectionOption = DirectionHint["directions"][number];

function useOpenDialog(ref: RefObject<HTMLDialogElement | null>): void {
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    (dialog.querySelector<HTMLInputElement>("input:checked")
      ?? dialog.querySelector<HTMLInputElement>("input")
      ?? dialog.querySelector<HTMLButtonElement>("button"))?.focus({ preventScroll: true });
    return () => dialog.close();
  }, [ref]);
}

function handleCancel(event: SyntheticEvent, onClose: () => void): void {
  event.preventDefault();
  onClose();
}

/** The sentence assistive technology hears; sighted players read the same facts from the pill. */
function guidanceText(hint: DirectionHint, option: DirectionOption, copy: GoalCopy): string {
  if (hint.directions.length < 2) return `${copy.directionDistance(option.targetHops)}。向きは固定です`;
  return directionGuidance(option.targetHops, hint.closerDirections.includes(option.direction), hint.closerDirections.length > 0, copy);
}

function distanceText(targetHops: number, copy: GoalCopy): string {
  if (!Number.isFinite(targetHops)) return copy.noDistanceText;
  return targetHops === 0 ? copy.atGoalText : `${TARGET_PROXIMITY_COPY.countPrefix}${targetHops}${TARGET_PROXIMITY_COPY.stationSuffix}`;
}

/** The fill alone tells nearer from farther, like the HUD pill; no fill when the directions do not differ. */
function pillClass(hint: DirectionHint, option: DirectionOption): string {
  if (hint.closerDirections.length === 0) return "hud-pill";
  return `hud-pill hud-pill--${hint.closerDirections.includes(option.direction) ? "closer" : "farther"}`;
}

function lineColor(badge: LineBadgeModel): CSSProperties {
  return { "--choice-line": badge.color ?? "var(--color-border)" } as CSSProperties;
}

interface DirectionRowProps {
  hint: DirectionHint;
  option: DirectionOption;
  label: string;
  nextStation: string;
  showDistance: boolean;
  copy: GoalCopy;
}

/** One direction: arrow, terminus side, next stop, and the distance left to the goal. */
function DirectionRow({ hint, option, label, nextStation, showDistance, copy }: DirectionRowProps): React.JSX.Element {
  return (
    <span className="item-direction">
      <svg className="item-direction__arrow" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M4 12h15M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="item-direction__copy">
        <span className="item-direction__label"><PhraseText text={label} /></span>
        <span className="item-direction__next">次は <PhraseText text={nextStation} /></span>
      </span>
      {showDistance && <span className={pillClass(hint, option)}>{distanceText(option.targetHops, copy)}</span>}
    </span>
  );
}

export function ItemUseDialog({
  kind, instanceId, view, network, presentation, onChoose, onClose, timeLimit, goalCopy = LOOP_GOAL_COPY,
}: ItemUseDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const groupId = useId();
  useOpenDialog(dialogRef);

  const existing = view.draft.items[0];
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(
    existing?.kind === "route-ticket" && existing.instanceId === instanceId ? existing.serviceId : null,
  );
  const [selectedDirection, setSelectedDirection] = useState<Direction | null>(
    existing?.kind === "direction-ticket" && existing.instanceId === instanceId ? existing.direction : null,
  );
  const confirmChoice = () => {
    if (kind === "route-ticket" && selectedServiceId) {
      onChoose({ kind: "route-ticket", instanceId, serviceId: selectedServiceId });
    } else if (kind === "direction-ticket" && selectedDirection !== null) {
      onChoose({ kind: "direction-ticket", instanceId, direction: selectedDirection });
    }
  };
  const badgeFor = (serviceId: string): LineBadgeModel =>
    lineBadgeFor(serviceId, presentation, network.servicesById.get(serviceId)?.color ?? undefined);
  const describe = (serviceId: string, option: DirectionOption) => ({
    label: directionLabel(network, serviceId, option.direction),
    nextStation: stationName(network, option.nextStationId, presentation),
  });
  const isRoute = kind === "route-ticket";
  const routes = view.hints.routes.filter((route) => route.selectable);
  const routeGroups = presentation.candidateRows(routes.map((route) => route.serviceId));
  const routeById = new Map(view.hints.routes.map((route) => [route.serviceId, route]));
  const suspendedServices = !view.hints.suspensionIgnored
    ? view.hints.suspendedServiceIds.filter((serviceId) =>
      network.servicesByStation.get(view.position.currentStationId)?.includes(serviceId) && !routeById.has(serviceId))
    : [];
  const currentServiceId = view.position.currentServiceId;
  const currentBadge = badgeFor(currentServiceId);
  const directionHint = view.hints.direction;

  return (
    <dialog
      ref={dialogRef}
      className="dialog item-dialog item-dialog--choice"
      aria-labelledby={titleId}
      onCancel={(event) => handleCancel(event, onClose)}
    >
      <div className="dialog__body">
        <header className="item-dialog__header">
          {timeLimit}
          <h2 id={titleId} className="dialog__title">{isRoute ? "乗る路線を選ぶ" : "進む向きを選ぶ"}</h2>
          {!isRoute && <p className="item-dialog__line"><LineBadge model={currentBadge} size="lg" /></p>}
          <p className="item-dialog__hint"><PhraseText text={isRoute ? `進む向きは抽選です。${goalCopy.distanceHint}` : goalCopy.distanceHint} /></p>
        </header>
        <div className="item-dialog__scroll">
          {isRoute ? (
            <>
              {routes.length > 0 && <fieldset className="item-dialog__choices">
                <legend className="visually-hidden">乗る路線</legend>
                {routeGroups.flatMap((group) => group.serviceIds.map((serviceId, index) => {
                  const route = routeById.get(serviceId)!;
                  const service = network.servicesById.get(serviceId);
                  const variant = service && service.name !== group.name ? service.name
                    : group.serviceIds.length > 1 ? `系統${index + 1}` : null;
                  const { name, detail } = splitLineName(group.name);
                  const badge = badgeFor(serviceId);
                  const rows = route.direction.directions.map((option) => ({ option, ...describe(serviceId, option) }));
                  const spoken = rows.map(({ option, label, nextStation }) =>
                    `${label}：${nextStation}、${guidanceText(route.direction, option, goalCopy)}`).join("。 ");
                  return <label
                    key={serviceId}
                    className={`item-choice item-choice--line item-route-option${route.isTarget ? " item-route-option--target" : ""}`}
                    style={lineColor(badge)}
                  >
                    <input
                      type="radio"
                      name={groupId}
                      value={serviceId}
                      aria-label={`${group.name}${variant ? ` — ${variant}` : ""} ${spoken}`}
                      checked={selectedServiceId === serviceId}
                      onChange={() => setSelectedServiceId(serviceId)}
                    />
                    <span className="item-route-option__head">
                      <LineBadge model={badge} showName={false} />
                      <span className="item-route-option__name"><PhraseText text={name} /></span>
                      <span className="item-choice__mark" aria-hidden="true" />
                    </span>
                    {(detail ?? variant) && <span className="item-route-option__detail">
                      <PhraseText text={[detail, variant].filter((part) => part !== null).join("・")} />
                    </span>}
                    <span className="item-route-option__directions">
                      {rows.map(({ option, label, nextStation }) => <DirectionRow
                        key={option.direction} hint={route.direction} option={option} label={label} nextStation={nextStation}
                        showDistance={goalCopy.distanceOnGoalLines || !route.isTarget} copy={goalCopy}
                      />)}
                    </span>
                  </label>;
                }))}
              </fieldset>}
              {suspendedServices.length > 0 && <section className="item-dialog__suspended" aria-label="運休中の路線">
                <h3>運休中で選べない路線</h3>
                <ul>{suspendedServices.map((serviceId) => <li key={serviceId} aria-disabled="true">
                  <LineBadge model={badgeFor(serviceId)} />
                </li>)}</ul>
              </section>}
              {routes.length === 0 && <p>この駅では路線を選べません。</p>}
            </>
          ) : (
            <fieldset className="item-dialog__choices">
              <legend className="visually-hidden">進む方向</legend>
              {directionHint.directions.map((option) => {
                const { label, nextStation } = describe(currentServiceId, option);
                return <label key={option.direction} className="item-choice item-choice--line item-direction-option" style={lineColor(currentBadge)}>
                  <input
                    type="radio"
                    name={groupId}
                    value={option.direction}
                    aria-label={`${label} ${nextStation}。${guidanceText(directionHint, option, goalCopy)}`}
                    checked={selectedDirection === option.direction}
                    onChange={() => setSelectedDirection(option.direction)}
                  />
                  <DirectionRow hint={directionHint} option={option} label={label} nextStation={nextStation} showDistance copy={goalCopy} />
                  <span className="item-choice__mark" aria-hidden="true" />
                </label>;
              })}
            </fieldset>
          )}
        </div>
        <div className="dialog__actions">
          <button type="button" onClick={onClose}>キャンセル</button>
          <button
            type="button"
            className="button-primary"
            disabled={isRoute ? selectedServiceId === null : selectedDirection === null}
            onClick={confirmChoice}
          >
            {isRoute ? "この路線に決める" : "この方向に決める"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
