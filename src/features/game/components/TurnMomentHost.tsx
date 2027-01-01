import { Children, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode, RefCallback, RefObject } from "react";
import type { DeepReadonly, ItemTurnRecord } from "../../../types/network";
import { SHORT_SIDE_PANEL_MEDIA_QUERY } from "../../map/mapConfig";
import type { RollAttempt } from "../animation/turnMoments";
import type { TurnPublicationPhase, TurnRevealState } from "../turnMomentPresentation";
import type { RouteRailModel } from "../routeRail";
import { HUD_FLOATS_LAYOUT_EVENT, HUD_FLOATS_SELECTOR, MAP_TOP_COVER_SELECTOR } from "../hudFloats";
import { RouteRail } from "./RouteRail";
import { LotteryReveal, type LotteryRevealProps } from "./LotteryReveal";
import { ItemPickupMoment } from "./ItemPickupMoment";
import type { ItemPickupMomentProps } from "./ItemPickupMoment";
import { diceTumbleModelFor, isDiceFace, type DiceTumbleModel } from "./DiceTumble";

/** A plain rectangle in viewport (CSS pixel) coordinates. */
export interface RectBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export type PlacementRegion = "above" | "below" | "left" | "right" | "map" | "viewport";

export interface TurnMomentPlacement {
  /** The free rectangle the moment may use, clipped to the viewport. Never negative, never NaN. */
  readonly rect: RectBox;
  /** Centre of `rect`; for the board this is the visible map centre. */
  readonly centerX: number;
  readonly centerY: number;
  /** Which free area was chosen; `map` / `viewport` are the documented fallbacks. */
  readonly region: PlacementRegion;
}

export type SettleMotion =
  | {
    readonly kind: "flight";
    readonly translateX: number;
    readonly translateY: number;
    readonly scaleX: number;
    readonly scaleY: number;
    readonly opacityFrom: number;
    readonly opacityTo: number;
  }
  | { readonly kind: "fade"; readonly opacityFrom: number; readonly opacityTo: number };

/** An optional element the moment animates toward. Callback refs and ref objects are both accepted. */
export type TurnMomentTargetRef = RefObject<HTMLElement | null> | RefCallback<HTMLElement>;

/** Optional animation targets threaded `GamePanel` -> `GameHud` / `InventoryPanel`. All are measured, never styled. */
export interface TurnMomentTargets {
  /** The ride (service name) value in the HUD. */
  readonly ride?: TurnMomentTargetRef;
  /** The direction value in the HUD. */
  readonly direction?: TurnMomentTargetRef;
  /** Inventory slot boxes by index (empty slots included). */
  readonly slots?: readonly (RefObject<HTMLElement | null> | null | undefined)[];
  /** The inventory header box. */
  readonly inventoryHeader?: RefObject<HTMLElement | null>;
}

export const TURN_MOMENT_MAP_SELECTOR: string = ".map-container";
export const TURN_MOMENT_PANEL_SELECTOR: string = ".game-panel";
const LOTTERY_BOARD_SELECTOR: string = ".lottery-reveal";

const EMPTY_RECT: RectBox = { left: 0, top: 0, width: 0, height: 0 };
const FADE_OPACITY_FROM: number = 1;
const FADE_OPACITY_TO: number = 0;

/** Assigns an element to an optional callback ref or ref object. */
export function setTargetRef(ref: TurnMomentTargetRef | null | undefined, element: HTMLElement | null): void {
  if (!ref) return;
  if (typeof ref === "function") {
    ref(element);
    return;
  }
  ref.current = element;
}

function isUsableRect(rect: RectBox | null | undefined): rect is RectBox {
  if (!rect) return false;
  const { left, top, width, height } = rect;
  return Number.isFinite(left) && Number.isFinite(top) && Number.isFinite(width) && Number.isFinite(height)
    && width > 0 && height > 0;
}

/** The overlap of two rectangles, or null when they do not overlap with positive area. */
function intersect(a: RectBox, b: RectBox): RectBox | null {
  const left: number = Math.max(a.left, b.left);
  const top: number = Math.max(a.top, b.top);
  const right: number = Math.min(a.left + a.width, b.left + b.width);
  const bottom: number = Math.min(a.top + a.height, b.top + b.height);
  if (!(right > left) || !(bottom > top)) return null;
  return { left, top, width: right - left, height: bottom - top };
}

function placementOf(rect: RectBox, region: PlacementRegion): TurnMomentPlacement {
  return { rect, centerX: rect.left + rect.width / 2, centerY: rect.top + rect.height / 2, region };
}

/**
 * Chooses the largest free rectangle that does not overlap the panel, inside the visible map.
 *
 * Both the map and the panel are clipped to the viewport first. The candidates are the strips above, below, left of
 * and right of the (clipped) panel, each spanning the full map extent on the other axis. The largest area wins; equal
 * areas resolve in the fixed order above, below, left, right. Fallbacks, all documented and never NaN or negative:
 * - no usable panel, or one that does not overlap the map -> the whole clipped map (`map`);
 * - no usable map -> the whole viewport (`viewport`);
 * - the panel leaves no free strip -> the whole clipped map (or viewport);
 * - no usable viewport -> an empty rectangle at the origin (`viewport`).
 */
function turnMomentPlacementCandidates(
  viewport: RectBox | null | undefined,
  map: RectBox | null | undefined,
  panel: RectBox | null | undefined,
): readonly TurnMomentPlacement[] {
  if (!isUsableRect(viewport)) return [placementOf(EMPTY_RECT, "viewport")];
  const clippedMap: RectBox | null = isUsableRect(map) ? intersect(viewport, map) : null;
  const area: RectBox = clippedMap ?? viewport;
  const fallbackRegion: PlacementRegion = clippedMap ? "map" : "viewport";
  const clippedPanel: RectBox | null = isUsableRect(panel) ? intersect(viewport, panel) : null;
  const blocked: RectBox | null = clippedPanel ? intersect(area, clippedPanel) : null;
  if (!blocked) return [placementOf(area, fallbackRegion)];

  const areaRight: number = area.left + area.width;
  const areaBottom: number = area.top + area.height;
  const blockedRight: number = blocked.left + blocked.width;
  const blockedBottom: number = blocked.top + blocked.height;
  const candidates: readonly { readonly region: PlacementRegion; readonly rect: RectBox }[] = [
    { region: "above", rect: { left: area.left, top: area.top, width: area.width, height: blocked.top - area.top } },
    { region: "below", rect: { left: area.left, top: blockedBottom, width: area.width, height: areaBottom - blockedBottom } },
    { region: "left", rect: { left: area.left, top: area.top, width: blocked.left - area.left, height: area.height } },
    { region: "right", rect: { left: blockedRight, top: area.top, width: areaRight - blockedRight, height: area.height } },
  ];
  const placements: readonly TurnMomentPlacement[] = candidates
    .filter((candidate) => isUsableRect(candidate.rect))
    .map((candidate) => placementOf(candidate.rect, candidate.region));
  return placements.length > 0 ? placements : [placementOf(area, fallbackRegion)];
}

export function chooseTurnMomentPlacement(
  viewport: RectBox | null | undefined,
  map: RectBox | null | undefined,
  panel: RectBox | null | undefined,
): TurnMomentPlacement {
  const candidates: readonly TurnMomentPlacement[] = turnMomentPlacementCandidates(viewport, map, panel);
  let best: TurnMomentPlacement = candidates[0]!;
  for (const candidate of candidates.slice(1)) {
    if (candidate.rect.width * candidate.rect.height > best.rect.width * best.rect.height) best = candidate;
  }
  return best;
}

/**
 * Motion for a settling element. A usable target (finite, non-zero, overlapping the viewport) gives a
 * transform flight from the source box onto the target box; anything else gives a local fade, which needs no target.
 */
export function chooseSettleMotion(
  source: RectBox | null | undefined,
  target: RectBox | null | undefined,
  viewport: RectBox | null | undefined,
): SettleMotion {
  const fade: SettleMotion = { kind: "fade", opacityFrom: FADE_OPACITY_FROM, opacityTo: FADE_OPACITY_TO };
  if (!isUsableRect(source) || !isUsableRect(target) || !isUsableRect(viewport)) return fade;
  if (!intersect(viewport, target)) return fade;
  return {
    kind: "flight",
    translateX: target.left + target.width / 2 - (source.left + source.width / 2),
    translateY: target.top + target.height / 2 - (source.top + source.height / 2),
    scaleX: target.width / source.width,
    scaleY: target.height / source.height,
    opacityFrom: FADE_OPACITY_FROM,
    opacityTo: FADE_OPACITY_TO,
  };
}

/**
 * Space kept free next to a viewport edge for the MapLibre controls while the card takes pointer events: the
 * zoom group and the 全体 / 山手線 column on the right (10px margin + 56px + 18px, the toast column uses the same
 * 84px), the compact attribution toggle top-left and the attribution text bottom-right (10px margin + 44px).
 */
export const MAP_CONTROL_CLEARANCE_PX: Readonly<{ top: number; right: number; bottom: number; left: number }> = {
  top: 56, right: 84, bottom: 56, left: 56,
};
/** Smallest card region worth keeping; below it the clearance shrinks proportionally instead of vanishing. */
export const MIN_CARD_REGION_PX: number = 112;
/** A region edge closer than this to the viewport edge counts as touching it. */
const EDGE_TOLERANCE_PX: number = 1;
const MAP_CONTROL_GAP_PX: number = 4;
const MAP_CONTROL_GAP_DIAMETER_PX: number = MAP_CONTROL_GAP_PX * 2;
const OVERVIEW_RESERVED_BUTTON_COUNT: number = 3;
const BOARD_MEASUREMENT_TOLERANCE_PX: number = 0.05;
/** Leave a subpixel-rounding guard when fitting a card against the viewport boundary. */
const CARD_FIT_GAP_PX: number = 1;

function edgeInsets(size: number, wantStart: number, wantEnd: number): readonly [number, number] {
  const wanted: number = wantStart + wantEnd;
  if (wanted <= 0 || size - wanted >= MIN_CARD_REGION_PX) return [wantStart, wantEnd];
  const scale: number = Math.max(0, size - MIN_CARD_REGION_PX) / wanted;
  return [wantStart * scale, wantEnd * scale];
}

export interface EdgeInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/**
 * Padding that keeps a content-sized card, centred in the placement rectangle, away from every viewport edge the
 * rectangle touches, so the card (which takes pointer events) stays clear of the map controls along those edges.
 * Edges next to the panel get no padding. When the rectangle is too small to keep `MIN_CARD_REGION_PX`, the
 * padding shrinks proportionally; it is never negative. The rectangle itself is unchanged.
 */
export function mapControlInsets(rect: RectBox, viewport: RectBox): EdgeInsets {
  const touchesLeft: boolean = rect.left <= viewport.left + EDGE_TOLERANCE_PX;
  const touchesTop: boolean = rect.top <= viewport.top + EDGE_TOLERANCE_PX;
  const touchesRight: boolean = rect.left + rect.width >= viewport.left + viewport.width - EDGE_TOLERANCE_PX;
  const touchesBottom: boolean = rect.top + rect.height >= viewport.top + viewport.height - EDGE_TOLERANCE_PX;
  const [left, right] = edgeInsets(rect.width, touchesLeft ? MAP_CONTROL_CLEARANCE_PX.left : 0,
    touchesRight ? MAP_CONTROL_CLEARANCE_PX.right : 0);
  const [top, bottom] = edgeInsets(rect.height, touchesTop ? MAP_CONTROL_CLEARANCE_PX.top : 0,
    touchesBottom ? MAP_CONTROL_CLEARANCE_PX.bottom : 0);
  return { top, right, bottom, left };
}

/**
 * Smallest uniform scale for the split-flap lottery board. Below it the board stays at this scale, centred, and its
 * region clips the excess (the pre-fit behaviour) rather than shrinking into illegibility.
 */
export const LOTTERY_FIT_MIN_SCALE: number = 0.5;
/** Short-side cards stay large enough for the board's 14px text floor. */
export const LOTTERY_SHORT_SIDE_FIT_MIN_SCALE: number = 0.8;

export interface BoxSize {
  readonly width: number;
  readonly height: number;
}

interface LotteryBoardMeasurement {
  readonly board: BoxSize;
  readonly viewport: BoxSize;
}

function isUsableSize(size: BoxSize | null | undefined): size is BoxSize {
  if (!size) return false;
  return Number.isFinite(size.width) && Number.isFinite(size.height) && size.width > 0 && size.height > 0;
}

/** Prefers the primary map strip, then alternates; only regions that fit both scaled board axes are ranked. */
export function chooseLotteryBoardRegion(
  preferred: readonly TurnMomentPlacement[],
  alternates: readonly TurnMomentPlacement[],
  board: BoxSize,
): TurnMomentPlacement | null {
  if (!isUsableSize(board)) return null;
  const minimumWidth: number = board.width * LOTTERY_SHORT_SIDE_FIT_MIN_SCALE;
  const minimumHeight: number = board.height * LOTTERY_SHORT_SIDE_FIT_MIN_SCALE;
  for (const group of [preferred, alternates]) {
    let best: TurnMomentPlacement | null = null;
    for (const candidate of group) {
      if (!isUsableRect(candidate.rect) || candidate.rect.width < minimumWidth || candidate.rect.height < minimumHeight) continue;
      if (!best || candidate.rect.width * candidate.rect.height > best.rect.width * best.rect.height) best = candidate;
    }
    if (best) return best;
  }
  return null;
}

/**
 * Uniform scale for the lottery card inside the region's content box (`rect` minus `insets`), from unscaled sizes.
 * A drawn `board` that already fits keeps exactly 1, even when the card box (`card`, which also holds the last row's
 * collapsed margin) is a little larger. Otherwise the whole card box is scaled to the free space minus a subpixel
 * guard, so no part of the tappable card reaches the floats or panel, never below `LOTTERY_FIT_MIN_SCALE`.
 * An unmeasurable board or free space keeps 1; an unmeasurable card falls back to the board.
 */
export function lotteryFitScale(board: BoxSize | null | undefined, rect: RectBox, insets: EdgeInsets,
  card?: BoxSize | null, minimumScale: number = LOTTERY_FIT_MIN_SCALE): number {
  if (!isUsableSize(board)) return 1;
  const availableWidth: number = rect.width - insets.left - insets.right;
  const availableHeight: number = rect.height - insets.top - insets.bottom;
  if (!Number.isFinite(availableWidth) || !Number.isFinite(availableHeight)) return 1;
  if (board.width <= availableWidth && board.height <= availableHeight) return 1;
  const box: BoxSize = isUsableSize(card)
    ? { width: Math.max(board.width, card.width), height: Math.max(board.height, card.height) }
    : board;
  const scale: number = Math.min((availableWidth - CARD_FIT_GAP_PX) / box.width,
    (availableHeight - CARD_FIT_GAP_PX) / box.height);
  return Math.min(1, Math.max(minimumScale, scale));
}

interface CardLayout {
  readonly placement: TurnMomentPlacement;
  readonly insets: EdgeInsets;
  readonly fit: boolean;
  readonly shortSideLottery?: boolean;
}

/** Free strips around an obstacle; overlapping candidates are intentional (only one will be used). */
function withoutControl(area: RectBox, control: RectBox): readonly RectBox[] {
  const blocked: RectBox | null = intersect(area, control);
  if (!blocked) return [area];
  return [
    { ...area, height: blocked.top - area.top },
    { ...area, top: blocked.top + blocked.height, height: area.top + area.height - blocked.top - blocked.height },
    { ...area, width: blocked.left - area.left },
    { ...area, left: blocked.left + blocked.width, width: area.left + area.width - blocked.left - blocked.width },
  ].filter(isUsableRect);
}

/**
 * Preserve the usual geometry if its effective width is at least 112px. Otherwise choose the largest map strip
 * clear of every measured control (including attribution), with a 4px gap. The alternate strip must provide
 * at least 112px on both axes; its card is fitted uniformly if necessary. If no such strip exists, omit the
 * decorative card rather than cover controls or silently reduce the minimum; the panel's Skip remains usable.
 */
function cardLayout(chosen: TurnMomentPlacement, viewport: RectBox, controls: readonly RectBox[], attribution: readonly RectBox[]): CardLayout | null {
  const insets: EdgeInsets = mapControlInsets(chosen.rect, viewport);
  let right: number = insets.right;
  for (const control of controls) {
    if (intersect(chosen.rect, control)) {
      right = Math.max(right, chosen.rect.left + chosen.rect.width - control.left + MAP_CONTROL_GAP_PX);
    }
  }
  if (chosen.rect.width - insets.left - right >= MIN_CARD_REGION_PX) {
    return { placement: chosen, insets: { ...insets, right }, fit: false };
  }

  let candidates: readonly RectBox[] = [chosen.rect];
  for (const control of [...controls, ...attribution]) {
    const obstacle: RectBox = {
      left: control.left - MAP_CONTROL_GAP_PX, top: control.top - MAP_CONTROL_GAP_PX,
      width: control.width + MAP_CONTROL_GAP_DIAMETER_PX, height: control.height + MAP_CONTROL_GAP_DIAMETER_PX,
    };
    candidates = candidates.flatMap((area) => withoutControl(area, obstacle));
  }
  const best: RectBox | undefined = candidates
    .filter((area) => area.width >= MIN_CARD_REGION_PX && area.height >= MIN_CARD_REGION_PX)
    .sort((a, b) => b.width * b.height - a.width * a.height)[0];
  return best ? { placement: placementOf(best, chosen.region), insets: { top: 0, right: 0, bottom: 0, left: 0 }, fit: true } : null;
}

function clearLotteryPlacements(placements: readonly TurnMomentPlacement[], controls: readonly RectBox[],
  attribution: readonly RectBox[]): readonly TurnMomentPlacement[] {
  const obstacles: readonly RectBox[] = [...controls, ...attribution].map((control) => ({
    left: control.left - MAP_CONTROL_GAP_PX,
    top: control.top - MAP_CONTROL_GAP_PX,
    width: control.width + MAP_CONTROL_GAP_DIAMETER_PX,
    height: control.height + MAP_CONTROL_GAP_DIAMETER_PX,
  }));
  return placements.flatMap((placement) => {
    let free: readonly RectBox[] = [placement.rect];
    for (const obstacle of obstacles) free = free.flatMap((rect) => withoutControl(rect, obstacle));
    return free.map((rect) => placementOf(rect, placement.region));
  });
}

function shortSideLotteryLayout(viewport: RectBox, map: RectBox | null, panel: RectBox | null,
  controls: readonly RectBox[], attribution: readonly RectBox[], board: BoxSize): CardLayout | null {
  const regions: readonly TurnMomentPlacement[] = turnMomentPlacementCandidates(viewport, map, panel);
  const preferredRegion: TurnMomentPlacement = chooseTurnMomentPlacement(viewport, map, panel);
  const preferred = regions.filter((candidate) => candidate.region === preferredRegion.region);
  const alternates = regions.filter((candidate) => candidate.region !== preferredRegion.region);
  const clearPreferred = clearLotteryPlacements(preferred, controls, attribution);
  const clearAlternates = clearLotteryPlacements(alternates, controls, attribution);
  const selected: TurnMomentPlacement | null = chooseLotteryBoardRegion(clearPreferred, clearAlternates, board);
  return selected ? {
    placement: selected,
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
    fit: true,
    shortSideLottery: true,
  } : null;
}

/**
 * The dice card for the current pre-move stage, or null when nothing is shown. The face is the attempt's saved raw
 * roll (from the saved adjustment decision or the accepted record); stamp labels come only from the accepted record
 * of this attempt. Omitted or skipped attempts and every other stage show no die.
 */
export function turnMomentDiceModel(
  attempt: RollAttempt | null,
  record: DeepReadonly<ItemTurnRecord> | null | undefined,
  reducedMotion: boolean,
): DiceTumbleModel | null {
  if (!attempt || attempt.motionOmitted || attempt.skipRequested) return null;
  if (attempt.stage !== "tumble" && attempt.stage !== "stamps") return null;
  if (!isDiceFace(attempt.rawRoll)) return null;
  const accepted = record && record.turn === attempt.recordTurn ? record : null;
  const stageMs: number = attempt.stage === "tumble" ? attempt.policy.timing.tumbleMs : attempt.policy.timing.stampsMs;
  return { ...diceTumbleModelFor(accepted, attempt.stage, stageMs, reducedMotion), rawRoll: attempt.rawRoll };
}

/** The arrival banner's content: the arrival station on the line that got there (the next ride stays unpublished). */
export interface ArrivalBannerModel {
  readonly stationName: string;
  readonly rail: RouteRailModel | null;
  readonly lineColor: string | null;
}

/**
 * The arrival banner while the presented turn is in its `arrival` stage, or null. Reduced motion, Skip and restored
 * results never reach that stage (their display is already published), so they never show a banner.
 */
export function turnMomentArrivalModel(
  phase: TurnPublicationPhase,
  revealStage: TurnRevealState,
  stationName: string,
  rail: RouteRailModel | null = null,
  lineColor: string | null = null,
): ArrivalBannerModel | null {
  if (phase !== "arrival" || revealStage !== "arrival") return null;
  return { stationName, rail, lineColor };
}

export interface ArrivalBannerProps {
  model: ArrivalBannerModel;
}

/** Decorative arrival card; the panel live region carries the announcement. No focusable content. */
export function ArrivalBanner({ model }: ArrivalBannerProps): React.JSX.Element {
  return (
    <div className="arrival-banner">
      <span className="arrival-banner__kicker">到着</span>
      <span className="arrival-banner__station">{model.stationName}</span>
      {model.rail && <RouteRail model={model.rail} color={model.lineColor} />}
    </div>
  );
}

export interface TurnMomentRects {
  readonly viewport: RectBox;
  readonly map: RectBox | null;
  readonly panel: RectBox | null;
  readonly floats: RectBox | null;
  readonly controls: readonly RectBox[];
  readonly attribution: readonly RectBox[];
}

export interface TurnMomentRectSources {
  readonly resolveMap?: () => Element | null;
  readonly resolvePanel?: () => Element | null;
  readonly resolveFloats?: () => Element | null;
}

/** The panel and the notices floating above it together form the occupied area for moment placement. */
export function occupiedPanelRect(panel: RectBox | null | undefined, floats: RectBox | null | undefined): RectBox | null {
  if (!isUsableRect(floats)) return isUsableRect(panel) ? panel : null;
  if (!isUsableRect(panel)) return floats;
  const left: number = Math.min(panel.left, floats.left);
  const top: number = Math.min(panel.top, floats.top);
  const right: number = Math.max(panel.left + panel.width, floats.left + floats.width);
  const bottom: number = Math.max(panel.top + panel.height, floats.top + floats.height);
  const union: RectBox = { left, top, width: right - left, height: bottom - top };
  return isUsableRect(union) ? union : null;
}

function boxOf(element: Element | null): RectBox | null {
  if (!element) return null;
  const rect: DOMRect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function shortSideViewport(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia(SHORT_SIDE_PANEL_MEDIA_QUERY).matches;
}

function overviewFootprintBox(element: Element, reserveThirdButton: boolean): RectBox | null {
  const box: RectBox | null = boxOf(element);
  if (!box || !reserveThirdButton || !shortSideViewport()) return box;
  const buttons: HTMLElement[] = Array.from(element.querySelectorAll<HTMLElement>("button"));
  const firstButton: HTMLElement | undefined = buttons[0];
  if (!firstButton) return box;
  const styles: CSSStyleDeclaration = getComputedStyle(element);
  const buttonHeight: number = firstButton.getBoundingClientRect().height;
  const rowGap: number = Number.parseFloat(styles.rowGap) || 0;
  const verticalPadding: number = (Number.parseFloat(styles.paddingTop) || 0) + (Number.parseFloat(styles.paddingBottom) || 0);
  const buttonCount: number = Math.max(buttons.length, OVERVIEW_RESERVED_BUTTON_COUNT);
  const gapCount: number = buttonCount - 1;
  const reservedHeight: number = verticalPadding + buttonHeight * buttonCount + rowGap * gapCount;
  return { ...box, height: Math.max(box.height, reservedHeight) };
}

function visibleFloatsBox(element: Element | null): RectBox | null {
  if (!element) return null;
  const style: CSSStyleDeclaration = getComputedStyle(element);
  if (style.visibility === "hidden" || style.display === "none") return null;
  const rect: RectBox | null = boxOf(element);
  return isUsableRect(rect) ? rect : null;
}

function viewportBox(): RectBox {
  return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}

function sameBox(a: RectBox | null, b: RectBox | null): boolean {
  if (a === null || b === null) return a === b;
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

function sameRects(a: TurnMomentRects | null, b: TurnMomentRects): boolean {
  return a !== null && sameBox(a.viewport, b.viewport) && sameBox(a.map, b.map) && sameBox(a.panel, b.panel)
    && sameBox(a.floats, b.floats)
    && a.controls.length === b.controls.length && a.controls.every((rect, index) => sameBox(rect, b.controls[index]!))
    && a.attribution.length === b.attribution.length && a.attribution.every((rect, index) => sameBox(rect, b.attribution[index]!));
}

function belowCover(map: RectBox | null, cover: RectBox | null): RectBox | null {
  if (!map || !cover) return map;
  const top: number = Math.min(Math.max(map.top, cover.top + cover.height), map.top + map.height);
  return { ...map, top, height: map.top + map.height - top };
}

/**
 * Measures the viewport, map and panel rectangles while `active`. Re-measures on window resize, any scroll (capture)
 * and size changes of the map and panel. It only reads layout; it never writes styles. Every listener and observer
 * is removed when `active` turns off or the component unmounts.
 */
export function useTurnMomentRects(active: boolean, sources: TurnMomentRectSources = {}, reserveThirdOverviewButton: boolean = false): TurnMomentRects | null {
  const [rects, setRects] = useState<TurnMomentRects | null>(null);
  const { resolveMap, resolvePanel, resolveFloats } = sources;
  useLayoutEffect(() => {
    if (!active) {
      setRects(null);
      return;
    }
    const mapElement: Element | null = resolveMap ? resolveMap() : document.querySelector(TURN_MOMENT_MAP_SELECTOR);
    const panelElement: Element | null = resolvePanel ? resolvePanel() : document.querySelector(TURN_MOMENT_PANEL_SELECTOR);
    const coverElement: Element | null = document.querySelector(MAP_TOP_COVER_SELECTOR);
    const floatsElement: Element | null = resolveFloats ? resolveFloats() : document.querySelector(HUD_FLOATS_SELECTOR);
    const measure = (): void => {
      const controls: readonly RectBox[] = Array.from(document.querySelectorAll(
        ".map-overview, .maplibregl-ctrl-top-right .maplibregl-ctrl-group",
      ), (element) => element.matches(".map-overview") ? overviewFootprintBox(element, reserveThirdOverviewButton) : boxOf(element)).filter(isUsableRect);
      const attribution: readonly RectBox[] = Array.from(document.querySelectorAll(".maplibregl-ctrl-attrib"), boxOf).filter(isUsableRect);
      const next: TurnMomentRects = { viewport: viewportBox(), map: belowCover(boxOf(mapElement), boxOf(coverElement)), panel: boxOf(panelElement),
        floats: visibleFloatsBox(floatsElement), controls, attribution };
      setRects((current: TurnMomentRects | null) => sameRects(current, next) ? current : next);
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { capture: true, passive: true });
    window.addEventListener(HUD_FLOATS_LAYOUT_EVENT, measure);
    const observer: ResizeObserver | null = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (mapElement) observer?.observe(mapElement);
    if (panelElement) observer?.observe(panelElement);
    if (floatsElement) observer?.observe(floatsElement);
    if (coverElement) observer?.observe(coverElement);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, { capture: true });
      window.removeEventListener(HUD_FLOATS_LAYOUT_EVENT, measure);
      observer?.disconnect();
    };
  }, [active, reserveThirdOverviewButton, resolveMap, resolvePanel, resolveFloats]);
  return rects;
}

export interface TurnMomentHostProps extends TurnMomentRectSources {
  /** The card content. Nothing renderable (null, undefined, false) renders no card. */
  children?: ReactNode;
  lottery?: LotteryRevealProps | null;
  pickup?: Omit<ItemPickupMomentProps, "centerX" | "centerY"> | null;
  /** Called when the visible card is tapped (Skip). Absent: the card only displays. */
  onTap?: () => void;
}

function preventFocusMove(event: { preventDefault: () => void }): void {
  event.preventDefault();
}

/**
 * Fixed, visual-only overlay host, rendered as a sibling of `.game-panel`. The whole subtree is `aria-hidden`, has
 * no focusable descendants and never takes focus. The host ignores pointer events; only the visible card receives
 * them, and pressing it does not move keyboard focus.
 */
export function TurnMomentHost({ children, lottery, pickup, onTap, resolveMap, resolvePanel, resolveFloats }: TurnMomentHostProps): React.JSX.Element {
  const hasCard: boolean = Boolean(lottery || pickup) || Children.toArray(children).length > 0;
  const isShortSideLottery: boolean = Boolean(lottery) && shortSideViewport();
  const rects: TurnMomentRects | null = useTurnMomentRects(hasCard, { resolveMap, resolvePanel, resolveFloats }, isShortSideLottery);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardScale, setCardScale] = useState<number>(1);
  const [cardVisible, setCardVisible] = useState<boolean>(true);
  const [lotteryBoardMeasurement, setLotteryBoardMeasurement] = useState<LotteryBoardMeasurement | null>(null);
  const layoutViewport: RectBox = rects?.viewport ?? viewportBox();
  const lotteryBoardSize: BoxSize | null = lotteryBoardMeasurement
    && lotteryBoardMeasurement.viewport.width === layoutViewport.width
    && lotteryBoardMeasurement.viewport.height === layoutViewport.height
    ? lotteryBoardMeasurement.board : null;
  const layout: CardLayout | null = useMemo(
    () => {
      if (!hasCard) return null;
      const viewport: RectBox = rects?.viewport ?? viewportBox();
      const panel: RectBox | null = occupiedPanelRect(rects?.panel, rects?.floats);
      const chosen: TurnMomentPlacement = chooseTurnMomentPlacement(viewport, rects?.map, panel);
      if (isShortSideLottery) {
        if (lotteryBoardSize) {
          return shortSideLotteryLayout(viewport, rects?.map ?? null, panel, rects?.controls ?? [],
            rects?.attribution ?? [], lotteryBoardSize);
        }
        return { placement: chosen, insets: { top: 0, right: 0, bottom: 0, left: 0 }, fit: true, shortSideLottery: true };
      }
      return cardLayout(chosen, viewport, rects?.controls ?? [], rects?.attribution ?? []);
    },
    [hasCard, isShortSideLottery, lotteryBoardSize, rects],
  );
  // The pickup positions itself on the viewport; every other card shrinks into its free space.
  const fitsRegion: boolean = !pickup && !layout?.fit;
  useLayoutEffect(() => {
    const card: HTMLDivElement | null = cardRef.current;
    if (pickup || !card || !layout) return;
    const fit = (): void => {
      // Undo our own scale to retain fractional layout pixels (offset sizes round and can overflow the viewport).
      // The card itself has no decorative animation; its children's transforms do not affect these bounds.
      const bounds: DOMRect = card.getBoundingClientRect();
      const appliedScale: number = Number(getComputedStyle(card).scale) || 1;
      const width: number = bounds.width / appliedScale;
      const height: number = bounds.height / appliedScale;
      if (width <= 0 || height <= 0) return;
      const measuredBoard: DOMRect | undefined = card.querySelector(LOTTERY_BOARD_SELECTOR)?.getBoundingClientRect();
      const boardSize: BoxSize = measuredBoard
        ? { width: measuredBoard.width / appliedScale, height: measuredBoard.height / appliedScale }
        : { width, height };
      if (lottery && measuredBoard) {
        const measuredViewport: BoxSize = { width: window.innerWidth, height: window.innerHeight };
        setLotteryBoardMeasurement((current) => current
          && current.viewport.width === measuredViewport.width && current.viewport.height === measuredViewport.height
          && Math.abs(current.board.width - boardSize.width) <= BOARD_MEASUREMENT_TOLERANCE_PX
          && Math.abs(current.board.height - boardSize.height) <= BOARD_MEASUREMENT_TOLERANCE_PX
          ? current : { board: boardSize, viewport: measuredViewport });
      }
      if (layout.shortSideLottery) {
        const scale: number = lotteryFitScale(boardSize, layout.placement.rect, layout.insets, { width, height },
          LOTTERY_SHORT_SIDE_FIT_MIN_SCALE);
        setCardScale(scale);
        setCardVisible(scale >= LOTTERY_SHORT_SIDE_FIT_MIN_SCALE);
        return;
      }
      if (!layout.fit) {
        // The usual placement keeps the card's own width; only a card taller or wider than the free space shrinks
        // (chips above a short phone panel leave little height). For the lottery the drawn board is measured. Its last row's margin collapses into the card box, so the board itself decides whether it fits.
        setCardScale(lotteryFitScale(boardSize, layout.placement.rect, layout.insets, { width, height }));
        setCardVisible(true);
        return;
      }
      const scale: number = Math.min(1, (layout.placement.rect.width - CARD_FIT_GAP_PX) / width,
        (layout.placement.rect.height - CARD_FIT_GAP_PX) / height);
      // Fitted cards must remain legible; the viewport-positioned pickup bypasses fitting.
      setCardScale(scale);
      setCardVisible(width * scale >= MIN_CARD_REGION_PX);
    };
    fit();
    const observer: ResizeObserver | null = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(card);
    return () => observer?.disconnect();
  }, [layout, children, lottery, pickup]);
  const cardStyle: CSSProperties | undefined = !layout || pickup ? undefined
    : layout.shortSideLottery ? { maxWidth: "none", maxHeight: "none", flexShrink: 0, scale: cardScale, visibility: cardVisible ? undefined : "hidden" }
    : layout.fit ? { width: "100%", maxHeight: "none", flexShrink: 0, scale: cardScale, visibility: cardVisible ? undefined : "hidden" }
    // The card is measured at its natural height, so it must not be clamped to the region.
    : fitsRegion ? { maxHeight: "none", scale: lottery || cardScale < 1 ? cardScale : undefined }
    : undefined;
  const boardScale: number = cardStyle?.scale === undefined ? 1 : cardScale;
  return (
    <div className="turn-moment-host" aria-hidden="true">
      {layout && <div
        className={`turn-moment-host__region${lottery?.stage === "lottery-settle" || pickup ? " turn-moment-host__region--settling" : ""}`}
        data-region={layout.placement.region}
        style={{
          left: layout.placement.rect.left,
          top: layout.placement.rect.top,
          width: layout.placement.rect.width,
          height: layout.placement.rect.height,
          boxSizing: "border-box",
          padding: `${layout.insets.top}px ${layout.insets.right}px ${layout.insets.bottom}px ${layout.insets.left}px`,
        } satisfies CSSProperties}
      >
        <div
          ref={cardRef}
          className={`turn-moment-host__card${lottery ? " turn-moment-host__card--lottery" : ""}${pickup ? " turn-moment-host__card--pickup" : ""}`}
          style={cardStyle}
          onPointerDown={preventFocusMove}
          onMouseDown={preventFocusMove}
          onClick={onTap}
        >{lottery ? <LotteryReveal {...lottery} boardScale={boardScale} /> : pickup
          ? <ItemPickupMoment {...pickup} centerX={layout.placement.centerX} centerY={layout.placement.centerY} />
          : children}</div>
      </div>}
    </div>
  );
}
