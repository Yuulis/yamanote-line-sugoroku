// Public surface of the game engine. Pure TypeScript: no React, DOM,
// MapLibre, clock, or global randomness may be imported here.

export type {
  BeneficialItemKind,
  DirectionLotteryPolicy,
  HarmfulItemKind,
  ItemEffectsState,
  ItemEvent,
  ItemInstance,
  ItemKind,
  ItemPolicy,
  ItemGameState,
  ItemPosition,
  ItemTurnCommand,
  PreRollItemCommand,
  ItemRollAdjustment,
  ItemTurnRecord,
  ItemRideRecord,
  ItemDeadheadRecord,
  ItemLandingSnapshot,
  PendingItemTurn,
  PendingItemRoll,
  PendingItemTurnDiscard,
  LandingChoice,
  ServiceKind,
  ServiceLotteryPolicy,
  StopReason,
} from "../../../types/network";
export { BENEFICIAL_ITEM_KINDS, HARMFUL_ITEM_KINDS, SERVICE_KINDS } from "../../../types/network";
export { GOAL_ARRIVAL_POLICIES, validateConfig } from "./config";
export {
  clearDetour,
  clearOversleep,
  consumeDelayDue,
  consumeInventoryInstance,
  createItemEffectsState,
  isDelayDue,
  pruneExpiredSuspensions,
  scheduleDelay,
  scheduleDetour,
  scheduleOversleep,
  scheduleSuspension,
} from "./itemEffects";
export { drawItemDrop, resolvePendingItemDiscard, seedItemRng, type ItemDropResult, type PendingItemDiscard } from "./items";
export { GameEngineError, type GameEngineErrorCode, isGameEngineError } from "./errors";
export { createGame, createItemGame, moveByRoll, playTurn, SAVE_VERSION } from "./game";
export {
  type CoverageOutlook, coverageOutlook, type CoverageSection, coverageSections, isCoverageGoal, openCoverageSections,
} from "./coverage";
export { checkGoal, hasFixedDirection, stopsAtGoal, targetSegmentIds } from "./goal";
export { nearestTargetStation, type NearestTargetStation, targetHopDistances } from "./proximity";
export {
  advanceWithMode,
  type DeadheadMovement,
  type ItemMovementResult,
  type MovementRequest,
  type RideMovement,
  type RideMovementRequest,
} from "./itemMovement";
export { relocationHops, shortestRoute } from "./relocation";
export {
  deadheadDestination,
  directionHint,
  itemLandingOptions,
  rapidHeadsTowardTarget,
  routeTicketOptions,
  type DirectionHint,
  type ItemOptionPosition,
  type RelocationOutcome,
  type RouteTicketOptions,
} from "./itemOptions";
export {
  drawLanding,
  filterLandingOptions,
  type FilteredLandingOptions,
  type LandingFilters,
  type LandingDraw,
  type LandingPosition,
  type LandingOptions,
  landingOptions,
  resolveLandingEvent,
  type ServiceSuspension,
} from "./landing";
export {
  buildRailwayNetwork,
  courseStopIndex,
  DIRECTIONS,
  serviceCourse,
  serviceCourses,
  servicePairs,
  stopsAhead,
  findSegment,
  movableDirections,
  nextStationId,
  platformPosition,
  type RailwayNetwork,
  type RailwayNetworkInput,
  type RailwayNetworkOptions,
  type TransferOption,
  transferOptions,
} from "./network";
export {
  type DieFace,
  type DieRoll,
  drawIndex,
  drawWeightedIndex,
  MAX_WEIGHT_TOTAL,
  faceFromDraw,
  type IndexDraw,
  indexFromDraw,
  isValidRngState,
  rollDie,
  seedRng,
} from "./rng";
export { type RestoreOptions, type SavedGameState, isItemSave, restoreGame, sameConfig, serializeGame, verifySeededHistory } from "./save";
export type {
  EndpointReachedEvent,
  GoalReachedEvent,
  LandingResolvedEvent,
  MoveEvent,
  MoveResult,
  ItemTurnEvent,
  ItemTurnResult,
  SegmentTraversedEvent,
} from "./types";

export { beginItemTurn, finishItemTurn, isReroll, resolveItemDiscard, playItemTurn, type ItemTurnDecisions } from "./itemTurn";
