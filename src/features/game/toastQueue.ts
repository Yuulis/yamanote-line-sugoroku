import type { ItemEvent, ItemKind } from "../../types/network";
import type { LastMove } from "./gameSession";
import { serviceName } from "./presentation";
import type { PresentationResolver } from "./presentationResolver";
import type { RailwayNetwork } from "./engine";
import { ITEM_DESCRIPTIONS } from "./itemPresentation";
import { LOOP_FULL_COUNT, LOOP_MILESTONES, type ProgressCrossing, type ProgressMilestone } from "./progressMilestones";

export const MAX_VISIBLE_TOASTS = 3;
export const TOAST_READING_MS = 4000;
/** Ordinary toasts never use the slot reserved for the sticky save failure. */
const ORDINARY_TOAST_SLOTS = MAX_VISIBLE_TOASTS - 1;

export type ToastTone = "neutral" | "good" | "bad";

export interface ToastInput {
  key: string;
  sessionId: number | null;
  turn: number | null;
  eventIndex: number | null;
  text: string;
  detail?: string;
  tone: ToastTone;
  itemKind?: ItemKind;
  /** A progress milestone shows a flag where an item toast shows its item. */
  milestone?: true;
  /** An achievement shows a medal, and waits for its turn on screen even when later turns are played. */
  achievement?: true;
  sticky: boolean;
  /** Absent means "turn": ordered by the `(turn, eventIndex)` cursor. */
  kind?: "turn" | "notice";
}

/** A one-off message outside turn order: it bypasses the cursor and is deduplicated by key per scope. */
export interface NoticeToastInput extends ToastInput {
  readonly kind: "notice";
  /** A later notice on the same topic takes the place of one that still waits. */
  readonly topic?: string;
}

interface ToastPresentation {
  tone: ToastTone;
  itemKind?: ItemKind;
}

function assertNever(value: never): never {
  throw new Error(`Unsupported item event: ${JSON.stringify(value)}`);
}

function toastPresentation(event: ItemEvent): ToastPresentation {
  switch (event.type) {
    case "pickup-retained":
    case "pickup-pending-discard":
    case "consumed":
      return { tone: "good", itemKind: event.item.kind };
    case "discarded":
      return { tone: "neutral", itemKind: event.item.kind };
    case "cancelled-by-certificate":
      return { tone: "good", itemKind: event.certificate.kind };
    case "harmful-scheduled":
      return { tone: "bad", itemKind: event.item };
    case "effect-activated":
      return { tone: "bad", itemKind: event.effect };
    case "effect-expired":
      return { tone: "good", itemKind: "suspension" };
    default:
      return assertNever(event);
  }
}

/** Keep toast copy brief; the full canonical event wording remains in the log and live region. */
export function itemEventToastText(
  event: ItemEvent,
  network: RailwayNetwork,
  presentation?: PresentationResolver,
): string {
  switch (event.type) {
    case "pickup-retained":
    case "pickup-pending-discard":
      return `${ITEM_DESCRIPTIONS[event.item.kind].name}を手に入れた！`;
    case "consumed":
      return `${ITEM_DESCRIPTIONS[event.item.kind].name}を使った`;
    case "discarded":
      return `${ITEM_DESCRIPTIONS[event.item.kind].name}を捨てた`;
    case "cancelled-by-certificate":
      return `${ITEM_DESCRIPTIONS[event.certificate.kind].name}で${ITEM_DESCRIPTIONS[event.item].name}を打ち消した`;
    case "harmful-scheduled":
      return event.effect === "suspension"
        ? `${serviceName(network, event.serviceId, presentation)}が運休！`
        : `${ITEM_DESCRIPTIONS[event.item].name}を拾ってしまった！`;
    case "effect-activated":
      return `${ITEM_DESCRIPTIONS[event.effect].name}が発動！`;
    case "effect-expired":
      return `${serviceName(network, event.serviceId, presentation)}の運休が終わった`;
    default:
      return assertNever(event);
  }
}

function itemEventToastDetail(event: ItemEvent, moveTurn: number): string | undefined {
  if (event.type !== "harmful-scheduled") return undefined;

  switch (event.effect) {
    case "delay":
      return `${event.dueTurn - moveTurn}ターン後の出目が1になります`;
    case "suspension":
      return `あと${event.expiresTurn - moveTurn}ターン、この路線に乗れません`;
    case "detour":
      return "次に乗り換えられる駅で、別の路線に移ります";
    case "oversleep":
      return "次のターンは終点まで進みます（環状線は6駅）";
    default:
      return assertNever(event);
  }
}

/** Convert canonical item events into deterministic, presentation-only toasts. */
export function turnToasts(
  sessionId: number,
  lastMove: LastMove | null,
  network: RailwayNetwork,
  presentation?: PresentationResolver,
): ToastInput[] {
  const record = lastMove?.itemRecord;
  if (!record) return [];

  const seenPickupIds = new Set<string>();
  const toasts: ToastInput[] = [];
  record.itemEvents.forEach((event, eventIndex) => {
    if (event.type === "pickup-retained" || event.type === "pickup-pending-discard") {
      if (seenPickupIds.has(event.item.id)) return;
      seenPickupIds.add(event.item.id);
    }
    const text = itemEventToastText(event, network, presentation);
    const detail = itemEventToastDetail(event, record.turn);
    const model = toastPresentation(event);
    toasts.push({
      key: `${sessionId}:${record.turn}:${eventIndex}`,
      sessionId,
      turn: record.turn,
      eventIndex,
      text,
      ...(detail === undefined ? {} : { detail }),
      ...model,
      sticky: false,
    });
  });
  return toasts;
}

/** Target-segment count whose completion is announced; #65 adds thresholds as further negative indexes. */
const TARGET_SEGMENTS_MILESTONE = LOOP_FULL_COUNT;
/** Negative, so the milestone sorts before every item event (indexes start at zero) of its turn. */
const MILESTONE_EVENT_INDEX = -1;

/** Lower milestones precede the full count, which precedes the turn's item events. */
export function progressMilestoneToast(
  sessionId: number,
  crossing: ProgressCrossing,
  milestones: readonly ProgressMilestone[] = LOOP_MILESTONES,
): ToastInput {
  const index = milestones.findIndex(({ count }) => count === crossing.threshold);
  const milestone = milestones[index];
  if (!milestone) throw new RangeError(`No milestone at ${crossing.threshold} segments; the full count uses targetSegmentsMilestoneToast`);
  return {
    key: `${sessionId}:milestone:target-segments:${crossing.threshold}`,
    sessionId,
    turn: crossing.turn,
    eventIndex: MILESTONE_EVENT_INDEX - milestones.length + index,
    text: milestone.text,
    tone: "neutral",
    milestone: true,
    sticky: false,
  };
}

/**
 * One-time notice that every target segment is complete. Keyed by session, it is queued at the first completion
 * turn, so the cursor rejects it on every later turn and after it expired.
 */
export function targetSegmentsMilestoneToast(
  sessionId: number,
  completionTurn: number,
  goalStationName: string,
): ToastInput {
  return {
    key: `${sessionId}:milestone:target-segments:${TARGET_SEGMENTS_MILESTONE}`,
    sessionId,
    turn: completionTurn,
    eventIndex: MILESTONE_EVENT_INDEX,
    text: `${TARGET_SEGMENTS_MILESTONE}区間を踏破！あとは${goalStationName}に着けばクリア`,
    tone: "neutral",
    milestone: true,
    sticky: false,
  };
}

/** After every item event of the turn: a turn never has this many. */
const FIRST_ACHIEVEMENT_EVENT_INDEX = 1000;

export function achievementToasts(
  sessionId: number,
  turn: number,
  /** `condition` only for what was hidden until now. */
  achievements: readonly { readonly id: string; readonly name: string; readonly condition?: string | undefined }[],
): ToastInput[] {
  return achievements.map(({ id, name, condition }, index) => ({
    key: `${sessionId}:achievement:${id}`,
    sessionId,
    turn,
    eventIndex: FIRST_ACHIEVEMENT_EVENT_INDEX + index,
    text: `実績：${name}`,
    ...(condition && { detail: condition }),
    tone: "good",
    achievement: true,
    sticky: false,
  }));
}

export function saveFailureToast(sessionId: number | null): ToastInput {
  return {
    key: `${sessionId}:save-failed`,
    sessionId,
    turn: null,
    eventIndex: null,
    text: "保存に失敗しました",
    tone: "bad",
    sticky: true,
  };
}

export interface ToastQueueState {
  readonly scope: number | null;
  readonly cursor: { readonly turn: number; readonly eventIndex: number } | null;
  readonly items: readonly ToastInput[];
  readonly saveFailed: boolean;
  /** Keys of notices accepted in this scope; a scope reset clears them. */
  readonly noticeKeys: readonly string[];
  /** Ordinary toasts shown at a time; the sticky save failure has a slot of its own. */
  readonly slots: number;
}

export const INITIAL_TOAST_QUEUE: ToastQueueState = {
  scope: null,
  cursor: null,
  items: [],
  saveFailed: false,
  noticeKeys: [],
  slots: ORDINARY_TOAST_SLOTS,
};

export function createToastQueue(scope: number | null, slots = ORDINARY_TOAST_SLOTS): ToastQueueState {
  return { scope, cursor: null, items: [], saveFailed: false, noticeKeys: [], slots };
}

export type ToastQueueAction =
  | { type: "enqueue"; scope: number | null; inputs: readonly ToastInput[] }
  | { type: "enqueueNotice"; scope: number | null; notice: NoticeToastInput }
  | { type: "withdrawNotice"; key: string }
  | { type: "expire"; key: string }
  | { type: "saveFailed" }
  | { type: "saveSucceeded" }
  | { type: "resetScope"; sessionId: number | null };

type ToastCursor = NonNullable<ToastQueueState["cursor"]>;

/** The input's position when it is newer than the scope's seen cursor; null otherwise. */
function newerPosition(cursor: ToastQueueState["cursor"], input: ToastInput): ToastCursor | null {
  if (input.kind === "notice" || input.sticky || input.turn === null || input.eventIndex === null) return null;
  const position = { turn: input.turn, eventIndex: input.eventIndex };
  if (!cursor) return position;
  const newer = position.turn > cursor.turn
    || (position.turn === cursor.turn && position.eventIndex > cursor.eventIndex);
  return newer ? position : null;
}

/** Keep visible toasts, waiting notices and achievements; drop waiting turn toasts from turns before `turn` (never shown). */
function dropWaitingBefore(items: readonly ToastInput[], turn: number, slots: number): readonly ToastInput[] {
  const waiting = items.slice(slots);
  const kept = waiting.filter((item) => item.kind === "notice" || item.achievement || (item.turn !== null && item.turn >= turn));
  return kept.length === waiting.length ? items : [...items.slice(0, slots), ...kept];
}

function enqueueToasts(state: ToastQueueState, scope: number | null, inputs: readonly ToastInput[]): ToastQueueState {
  if (scope !== state.scope) return state;
  let items = state.items;
  let cursor = state.cursor;
  for (const input of inputs) {
    if (input.sessionId !== state.scope) continue;
    const position = newerPosition(cursor, input);
    if (!position) continue;
    items = [...dropWaitingBefore(items, position.turn, state.slots), input];
    cursor = position;
  }
  return cursor === state.cursor ? state : { ...state, items, cursor };
}

/** Appends a notice to the shared FIFO without reading or moving the turn cursor. */
function enqueueNotice(state: ToastQueueState, scope: number | null, notice: NoticeToastInput): ToastQueueState {
  if (scope !== state.scope || notice.sessionId !== state.scope || notice.sticky) return state;
  if (state.noticeKeys.includes(notice.key)) return state;
  const outdated = (item: ToastInput, index: number): boolean =>
    index >= state.slots && notice.topic !== undefined && item.kind === "notice" && (item as NoticeToastInput).topic === notice.topic;
  return { ...state, items: [...state.items.filter((item, index) => !outdated(item, index)), notice], noticeKeys: [...state.noticeKeys, notice.key] };
}

function withdrawNotice(state: ToastQueueState, key: string): ToastQueueState {
  if (!state.noticeKeys.includes(key)) return state;
  const item = state.items.find((entry) => entry.key === key);
  if (item && item.kind !== "notice") return state;
  return {
    ...state,
    items: state.items.filter((entry) => entry.key !== key),
    noticeKeys: state.noticeKeys.filter((entry) => entry !== key),
  };
}

export function toastQueueReducer(state: ToastQueueState, action: ToastQueueAction): ToastQueueState {
  switch (action.type) {
    case "enqueue":
      return enqueueToasts(state, action.scope, action.inputs);
    case "enqueueNotice":
      return enqueueNotice(state, action.scope, action.notice);
    case "withdrawNotice":
      return withdrawNotice(state, action.key);
    case "expire": {
      if (action.key === saveFailureToast(state.scope).key || !state.items.some((item) => item.key === action.key)) return state;
      return { ...state, items: state.items.filter((item) => item.key !== action.key) };
    }
    case "saveFailed":
      return state.saveFailed ? state : { ...state, saveFailed: true };
    case "saveSucceeded":
      return state.saveFailed ? { ...state, saveFailed: false } : state;
    case "resetScope":
      return createToastQueue(action.sessionId, state.slots);
    default:
      return assertNever(action);
  }
}

export function visibleToasts(state: ToastQueueState): readonly ToastInput[] {
  const visible = state.items.slice(0, state.slots);
  return state.saveFailed ? [...visible, saveFailureToast(state.scope)] : visible;
}

export interface ToastReadingClock {
  remainingMs: number;
  runningSinceMs: number | null;
}

export function createReadingClock(): ToastReadingClock {
  return { remainingMs: TOAST_READING_MS, runningSinceMs: null };
}

export function resumeReadingClock(clock: ToastReadingClock, nowMs: number): ToastReadingClock {
  if (clock.runningSinceMs !== null || clock.remainingMs === 0) return clock;
  return { ...clock, runningSinceMs: nowMs };
}

export function pauseReadingClock(clock: ToastReadingClock, nowMs: number): ToastReadingClock {
  if (clock.runningSinceMs === null) return clock;
  const elapsedMs = Math.max(0, nowMs - clock.runningSinceMs);
  return { remainingMs: Math.max(0, clock.remainingMs - elapsedMs), runningSinceMs: null };
}

export function readingRemainingMs(clock: ToastReadingClock, nowMs: number): number {
  if (clock.runningSinceMs === null) return clock.remainingMs;
  return Math.max(0, clock.remainingMs - Math.max(0, nowMs - clock.runningSinceMs));
}
