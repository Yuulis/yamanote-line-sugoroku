// Network types. They follow the data contract described in data/README.md.

/**
 * Records stored in a built RailwayNetwork are immutable by contract, including
 * nested arrays and objects. To edit railway data, build a new network; mutating
 * records in place would leave network indexes and identity-keyed caches stale.
 */

export type NonEmptyArray<T> = [T, ...T[]];
export type LineId = string;
export interface LineMetadata { id: LineId; name: string; color: string }
export interface ServicesData { lines: LineMetadata[]; services: ServicePattern[] }

export type StationId = string;
export type ServiceId = string;
export type SegmentId = string;
/**
 * Which way a ride goes: the number of one of the service's courses, never 0.
 * 1 and -1 follow and reverse `stationIds`; only a branched service has others.
 */
export type Direction = number;

export interface Station {
  id: StationId;
  name: string;
  coordinates: [longitude: number, latitude: number];
  groupId?: string;
}

export type EndpointKind = "terminus" | "area-boundary" | "service-boundary";

export const SERVICE_KINDS = ["local", "rapid"] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];

interface ServicePatternBase {
  id: ServiceId;
  name: string;
  operator: string;
  kind: ServiceKind;
  lineIds: NonEmptyArray<LineId>;
  /** Every stop once: the order for direction 1, or any order when there are `courses`. */
  stationIds: StationId[];
  color: string;
  platformCoordinates: Record<StationId, [longitude: number, latitude: number]>;
}

/**
 * One through train of a branched service: its stops in travel order, up to
 * where it ends. A course may call at a station twice (大江戸線 at 都庁前); a
 * passenger boards it at the first call.
 */
export interface ServiceCourse {
  direction: Direction;
  label: string;
  stationIds: StationId[];
  end: EndpointKind;
}

interface DirectionLabels { forward: string; backward: string }

export type ServicePattern = ServicePatternBase & (
  | { circular: true; directionLabels: DirectionLabels; endpoints?: never; courses?: never }
  | { circular: false; directionLabels: DirectionLabels; endpoints: { first: EndpointKind; last: EndpointKind }; courses?: never }
  | { circular: false; courses: NonEmptyArray<ServiceCourse>; directionLabels?: never; endpoints?: never }
);

export interface Segment {
  id: SegmentId;
  serviceId: ServiceId;
  from: StationId;
  to: StationId;
  // The map shape lives in a separate GeoJSON, referenced by feature.id
  geometryFeatureIds: NonEmptyArray<string>;
}

/** Why a move ended: all pips used, goal truncation, or no next station (pips discarded). */
export type StopReason = "roll" | "goal" | "endpoint";

/** The service and direction the next move rides, decided on landing. */
export interface LandingChoice {
  serviceId: ServiceId;
  direction: Direction;
}

export interface MoveRecord {
  turn: number;
  roll: number;
  /** Service and direction ridden during this move (not the landing result). */
  serviceId: ServiceId;
  direction: Direction;
  fromStationId: StationId;
  toStationId: StationId;
  traversedSegmentIds: SegmentId[];
  stopReason: StopReason;
  /** The landing resolution at `toStationId` (forced ones included); null iff the move cleared. */
  landing: LandingChoice | null;
}

export interface ServiceLotteryPolicy {
  kindWeights: Readonly<Record<ServiceKind, number>>;
  target:
    | { kind: "weight"; weight: number }
    | { kind: "share"; numerator: number; denominator: number };
}

export interface DirectionLotteryPolicy {
  towardTargetWeight: number;
  awayFromTargetWeight?: number;
}

export const BENEFICIAL_ITEM_KINDS = [
  "route-ticket", "direction-ticket", "roll-adjust", "double", "rapid", "deadhead", "delay-certificate",
  "roll-adjust-2", "roll-adjust-3", "reroll", "transfer-guide", "local",
] as const;
export const HARMFUL_ITEM_KINDS = ["delay", "suspension", "detour", "oversleep"] as const;
export type BeneficialItemKind = (typeof BENEFICIAL_ITEM_KINDS)[number];
export type HarmfulItemKind = (typeof HARMFUL_ITEM_KINDS)[number];
export type ItemKind = BeneficialItemKind | HarmfulItemKind;
export type RollAdjustDelta = -3 | -2 | -1 | 1 | 2 | 3;

/** One inventory slot. IDs are deterministic within a turn history. */
export interface ItemInstance {
  id: string;
  kind: ItemKind;
}

/** JSON-safe harmful-effect state consumed by the item turn kernel. */
export interface ItemEffectsState {
  delayDueTurns: readonly number[];
  suspensions: readonly { serviceId: ServiceId; expiresTurn: number }[];
  detourPending: boolean;
  oversleepPending: boolean;
}

export type ItemEvent =
  | { type: "pickup-retained"; item: ItemInstance }
  | { type: "pickup-pending-discard"; item: ItemInstance; candidates: readonly ItemInstance[] }
  | { type: "discarded"; item: ItemInstance }
  | { type: "harmful-scheduled"; item: HarmfulItemKind; effect: "delay"; dueTurn: number }
  | { type: "harmful-scheduled"; item: HarmfulItemKind; effect: "suspension"; serviceId: ServiceId; expiresTurn: number }
  | { type: "harmful-scheduled"; item: HarmfulItemKind; effect: "detour" | "oversleep" }
  | { type: "cancelled-by-certificate"; item: HarmfulItemKind; certificate: ItemInstance }
  | { type: "consumed"; item: ItemInstance }
  | { type: "effect-activated"; effect: "delay" | "oversleep" | "detour" }
  | { type: "effect-expired"; effect: "suspension"; serviceId: ServiceId };

export interface ItemPolicy {
  dropChancePerMille: number;
  harmfulChancePercent: number;
  inventoryCapacity: number;
  maxActiveItemsPerTurn: number;
  delayTurns: number;
  suspensionTurns: number;
  fullInventoryPolicy: "player-chooses-discard";
  beneficialKinds: readonly BeneficialItemKind[];
  beneficialWeights: readonly number[];
  harmfulKinds: readonly HarmfulItemKind[];
}

export interface GameConfig {
  rulesetVersion: string;
  targetServiceId: ServiceId;
  startStationId: StationId;
  targetDirection: 1 | -1;
  goalArrivalPolicy: "truncate-on-target-service" | "exact-stop" | "pass-through";
  serviceLottery: ServiceLotteryPolicy;
  directionLottery: DirectionLotteryPolicy;
  itemPolicy?: ItemPolicy;
  /**
   * Coverage goal: the game clears on the move that rides the last section of
   * these services, in either direction. Absent for the loop goal (cover the
   * target service in the target direction, then return to the start). With a
   * coverage goal the target service and direction only say how a game starts.
   */
  coverServiceIds?: readonly ServiceId[];
  /**
   * Lines on the track of skip-stop goal services, calling at every station.
   * Their hops become the sections of the goal: riding them covers a section,
   * and so does a goal service that runs through it without stopping.
   */
  sectionServiceIds?: readonly ServiceId[];
}

export interface GameState {
  saveVersion: number;
  dataVersion: string;
  status: "ready" | "playing" | "moving" | "completed";
  config: GameConfig;
  currentStationId: StationId;
  currentServiceId: ServiceId;
  direction: Direction;
  turn: number;
  completedSegmentIds: SegmentId[]; // serialized as an array on save
  movementHistory: MoveRecord[];
  rngSeed: string;
  rngState: string;
}

/** Item turns keep classic state and records structurally separate. */
export type PreRollItemCommand =
  | { readonly kind: "route-ticket"; readonly instanceId: string; readonly serviceId: ServiceId }
  | { readonly kind: "direction-ticket"; readonly instanceId: string; readonly direction: Direction }
  | { readonly kind: "double" | "rapid" | "deadhead" | "transfer-guide" | "local"; readonly instanceId: string };

export interface ItemTurnCommand {
  readonly items: readonly PreRollItemCommand[];
}

export interface ItemRollAdjustment {
  readonly instanceId: string;
  readonly delta: RollAdjustDelta;
}

/** Replace the revealed die with a second one; the new face stands, even when it is lower. */
export interface ItemReroll {
  readonly instanceId: string;
  readonly reroll: true;
}

/** The one item a player may use after seeing the die. */
export type ItemRollDecision = ItemRollAdjustment | ItemReroll;

/** Serializable candidates after suspension and detour filtering. */
export interface ItemLandingSnapshot {
  stationId: StationId;
  services: readonly {
    serviceId: ServiceId;
    weight: number;
    directions: readonly Direction[];
    directionWeights: readonly number[];
  }[];
  suspensionIgnored: boolean;
  detourConsumed: boolean;
}

interface ItemRecordBase {
  turn: number;
  fromStationId: StationId;
  toStationId: StationId;
  command: ItemTurnCommand;
  traversedSegmentIds: SegmentId[];
  landing: LandingChoice | null;
  landingSnapshot: ItemLandingSnapshot | null;
  itemEvents: ItemEvent[];
  discardedInstanceId: string | null;
}

export interface ItemRideRecord extends ItemRecordBase {
  kind: "item-ride";
  resolvedRide: LandingChoice;
  /** The first die. A reroll keeps it here and stores the second die in `reroll`. */
  rawRoll: number;
  effectiveFace: number;
  adjustment: ItemRollAdjustment | null;
  reroll: { instanceId: string; roll: number } | null;
  movementMode: "normal" | "rapid" | "oversleep";
  pips: number;
  hopBudget: number;
  physicalHops: number;
  unusedPips: number;
  stopReason: StopReason;
}

/** 各停券: a ride of exactly one stop without a die. */
export interface ItemLocalRecord extends ItemRecordBase {
  kind: "local";
  resolvedRide: LandingChoice;
  rawRoll: null;
  effectiveFace: null;
  adjustment: null;
  movementMode: "local";
  pips: 1;
  hopBudget: 1;
  physicalHops: 1;
  unusedPips: 0;
  stopReason: "roll" | "goal";
}

export interface ItemDeadheadRecord extends ItemRecordBase {
  kind: "deadhead";
  resolvedRide: null;
  rawRoll: null;
  effectiveFace: null;
  adjustment: null;
  movementMode: "deadhead";
  pips: null;
  hopBudget: null;
  physicalHops: number;
  unusedPips: null;
  stopReason: "relocation";
  relocation: { fromStationId: StationId; toStationId: StationId; serviceId: ServiceId; direction: Direction; distance: number };
}

export type ItemTurnRecord = ItemRideRecord | ItemLocalRecord | ItemDeadheadRecord;

export type DeepReadonly<T> = T extends (...args: never[]) => unknown ? T
  : T extends readonly (infer U)[] ? readonly DeepReadonly<U>[]
    : T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;

export interface PendingItemRoll {
  readonly kind: "roll";
  readonly turn: number;
  readonly command: DeepReadonly<ItemTurnCommand>;
  readonly resolvedRide: DeepReadonly<LandingChoice>;
  readonly rawRoll: number;
  readonly rngStateAfterRoll: string;
}

export interface ItemPosition extends Omit<GameState, "movementHistory" | "config"> {
  config: GameConfig & { itemPolicy: ItemPolicy };
  inventory: ItemInstance[];
  effects: ItemEffectsState;
  itemRngState: string;
}

export interface PendingItemTurnDiscard {
  readonly kind: "discard";
  readonly turn: number;
  readonly item: DeepReadonly<ItemInstance>;
  readonly candidates: readonly DeepReadonly<ItemInstance>[];
  readonly nextItemRngState: string;
  readonly position: DeepReadonly<ItemPosition>;
  readonly record: DeepReadonly<ItemTurnRecord>;
}

export type PendingItemTurn = PendingItemRoll | PendingItemTurnDiscard;

export interface ItemGameState extends ItemPosition {
  movementHistory: ItemTurnRecord[];
  pending: PendingItemTurn | null;
}
