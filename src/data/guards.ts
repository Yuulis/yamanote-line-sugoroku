import type {
  DataSource,
  Manifest,
  Position,
  SegmentFeature,
  SegmentFeatureCollection,
  UiPresentation,
} from "../types/data";
import { SERVICE_KINDS, type LineMetadata, type ServiceCourse, type ServicesData, type Segment, type ServicePattern, type Station } from "../types/network";

const MAX_LONGITUDE = 180;
const MAX_LATITUDE = 90;
const MIN_LINE_POSITIONS = 2;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isNonEmptyArray(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length > 0;
}

export function isPosition(value: unknown): value is Position {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const [lon, lat] = value as unknown[];
  return (
    typeof lon === "number" &&
    typeof lat === "number" &&
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    Math.abs(lon) <= MAX_LONGITUDE &&
    Math.abs(lat) <= MAX_LATITUDE
  );
}

function isPositionList(value: unknown): value is Position[] {
  return (
    Array.isArray(value) &&
    value.length >= MIN_LINE_POSITIONS &&
    value.every(isPosition)
  );
}

export function isStation(value: unknown): value is Station {
  if (!isRecord(value)) return false;
  if (!isNonEmptyString(value.id) || !isNonEmptyString(value.name)) return false;
  if (!isPosition(value.coordinates) || value.coordinates.length !== 2) return false;
  return value.groupId === undefined || typeof value.groupId === "string";
}

export function isServicePattern(value: unknown): value is ServicePattern {
  if (!isRecord(value)) return false;
  const { platformCoordinates, stationIds } = value;
  if (!SERVICE_KINDS.some((kind) => kind === value.kind)) return false;
  if (!isNonEmptyArray(value.lineIds) || !value.lineIds.every(isNonEmptyString)) return false;
  if (new Set(value.lineIds).size !== value.lineIds.length) return false;
  if (!isNonEmptyArray(stationIds) || !stationIds.every(isNonEmptyString)) return false;
  if (new Set(stationIds).size !== stationIds.length) return false;
  if (typeof value.circular !== "boolean" || stationIds.length < (value.circular ? 3 : 2)) return false;
  if (
    !isRecord(platformCoordinates) ||
    Object.keys(platformCoordinates).length !== stationIds.length ||
    !stationIds.every((id) => Object.hasOwn(platformCoordinates, id) && isPosition(platformCoordinates[id]))
  ) return false;
  return hasDirections(value) && (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.name) &&
    isNonEmptyString(value.operator) &&
    isNonEmptyString(value.color)
  );
}

/** Two labelled directions and, off a loop, how each end stops; or the courses of a branched service. */
function hasDirections({ circular, courses, directionLabels, endpoints }: Record<string, unknown>): boolean {
  if (courses !== undefined) {
    return !circular && directionLabels === undefined && endpoints === undefined && isNonEmptyArrayOf(courses, isServiceCourse);
  }
  if (!isRecord(directionLabels) || !isNonEmptyString(directionLabels.forward) || !isNonEmptyString(directionLabels.backward)) return false;
  if (circular) return endpoints === undefined;
  return isRecord(endpoints) && isEndpointKind(endpoints.first) && isEndpointKind(endpoints.last);
}

/** Shape only; the engine checks the stops against the service. */
function isServiceCourse(value: unknown): value is ServiceCourse {
  return isRecord(value) && Number.isSafeInteger(value.direction) && value.direction !== 0 && isNonEmptyString(value.label) &&
    isNonEmptyArray(value.stationIds) && value.stationIds.every(isNonEmptyString) && isEndpointKind(value.end);
}

function isEndpointKind(value: unknown): boolean {
  return value === "terminus" || value === "area-boundary" || value === "service-boundary";
}

export function isSegment(value: unknown): value is Segment {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.serviceId) &&
    isNonEmptyString(value.from) &&
    isNonEmptyString(value.to) &&
    !("geometryFeatureId" in value) &&
    isNonEmptyArray(value.geometryFeatureIds) && value.geometryFeatureIds.every(isNonEmptyString)
  );
}

function isDataSource(value: unknown): value is DataSource {
  if (!isRecord(value)) return false;
  const yearIsValid =
    typeof value.year === "number" || isNonEmptyString(value.year);
  return (
    isNonEmptyString(value.name) &&
    isNonEmptyString(value.dataset) &&
    yearIsValid &&
    isNonEmptyString(value.baseDate) &&
    isNonEmptyString(value.url) &&
    isNonEmptyString(value.license) &&
    isNonEmptyString(value.attribution)
  );
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isManifest(value: unknown): value is Manifest {
  if (!isRecord(value)) return false;
  return (
    value.schemaVersion === 3 &&
    isNonEmptyString(value.dataVersion) &&
    isIsoDate(value.updatedAt) &&
    isDataSource(value.source) &&
    (!Object.hasOwn(value, "uiPresentation") || isUiPresentation(value.uiPresentation))
  );
}

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function isUniqueRecordList<T extends { id: string }>(
  value: unknown,
  guard: (item: unknown) => item is T,
): value is T[] {
  if (!Array.isArray(value) || !value.every(guard)) return false;
  return new Set(value.map((item) => item.id)).size === value.length;
}

function isUiOperator(value: unknown): value is UiPresentation["operators"][number] {
  return isRecord(value) && isNonEmptyString(value.id) && isNonEmptyString(value.name);
}

function isUiLineGroup(value: unknown): value is UiPresentation["lineGroups"][number] {
  if (!isRecord(value) || !isNonEmptyString(value.id) || !isNonEmptyString(value.name)) return false;
  if (!isNonEmptyString(value.operatorId) || typeof value.color !== "string" || !HEX_COLOR_PATTERN.test(value.color)) return false;
  if (!isNonEmptyArray(value.serviceIds) || !value.serviceIds.every(isNonEmptyString)) return false;
  return new Set(value.serviceIds).size === value.serviceIds.length;
}

function isUiStationPresentation(value: unknown): value is UiPresentation["stations"][number] {
  if (!isRecord(value) || !isNonEmptyString(value.id) || !Array.isArray(value.aliases)) return false;
  if (!isNonEmptyArray(value.aliases) || !value.aliases.every(isNonEmptyString)) return false;
  return new Set(value.aliases).size === value.aliases.length;
}

function isUiServiceStopName(value: unknown): value is UiPresentation["serviceStopNames"][number] {
  return isRecord(value) &&
    isNonEmptyString(value.serviceId) &&
    isNonEmptyString(value.stationId) &&
    isNonEmptyString(value.name);
}

/** Structural validation for presentation-only manifest data. */
export function isUiPresentation(value: unknown): value is UiPresentation {
  if (!isRecord(value) || value.version !== 1) return false;
  if (!isNonEmptyArray(value.operators) || !isNonEmptyArray(value.lineGroups)) return false;
  if (!isUniqueRecordList(value.operators, isUiOperator)) return false;
  if (!isUniqueRecordList(value.lineGroups, isUiLineGroup)) return false;
  if (!isUniqueRecordList(value.stations, isUiStationPresentation)) return false;
  if (!Array.isArray(value.serviceStopNames) || !value.serviceStopNames.every(isUiServiceStopName)) return false;

  const operatorIds = new Set(value.operators.map((operator) => operator.id));
  if (!value.lineGroups.every((group) => operatorIds.has(group.operatorId))) return false;

  const groupedServiceIds = value.lineGroups.flatMap((group) => group.serviceIds);
  if (new Set(groupedServiceIds).size !== groupedServiceIds.length) return false;

  const stopKeys = value.serviceStopNames.map((stop) => JSON.stringify([stop.serviceId, stop.stationId]));
  return new Set(stopKeys).size === stopKeys.length;
}

/** Cross-check presentation IDs against the separately loaded gameplay data. */
export function hasValidUiPresentationReferences(
  presentation: UiPresentation,
  stations: readonly Station[],
  services: ServicesData,
): boolean {
  const stationById = new Map(stations.map((station) => [station.id, station]));
  const serviceById = new Map(services.services.map((service) => [service.id, service]));
  const operatorIds = new Set(presentation.operators.map((operator) => operator.id));
  const groupedServiceIds = presentation.lineGroups.flatMap((group) => group.serviceIds);
  const groupedServiceIdSet = new Set(groupedServiceIds);
  if (groupedServiceIdSet.size !== groupedServiceIds.length || groupedServiceIdSet.size !== serviceById.size) {
    return false;
  }
  if (services.services.some((service) => !groupedServiceIdSet.has(service.id))) return false;

  for (const station of presentation.stations) {
    const canonical = stationById.get(station.id);
    if (!canonical || station.aliases.some((alias) => alias === canonical.name)) return false;
  }

  for (const group of presentation.lineGroups) {
    if (!operatorIds.has(group.operatorId)) return false;
    for (const serviceId of group.serviceIds) {
      const service = serviceById.get(serviceId);
      if (!service || service.operator !== group.operatorId) return false;
    }
  }

  for (const stop of presentation.serviceStopNames) {
    const station = stationById.get(stop.stationId);
    const service = serviceById.get(stop.serviceId);
    if (!station || !service || !service.stationIds.includes(stop.stationId) || stop.name === station.name) {
      return false;
    }
  }

  return true;
}

function isSegmentGeometry(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.type === "LineString") return isPositionList(value.coordinates);
  return false;
}

export function isSegmentFeature(value: unknown): value is SegmentFeature {
  if (!isRecord(value) || value.type !== "Feature") return false;
  if (!isNonEmptyString(value.id) || !isRecord(value.properties)) return false;
  const { featureId, serviceId, lineId, from, to } = value.properties;
  return (
    isNonEmptyString(featureId) &&
    value.id === featureId &&
    isNonEmptyString(serviceId) &&
    isNonEmptyString(lineId) &&
    isNonEmptyString(from) &&
    isNonEmptyString(to) &&
    isSegmentGeometry(value.geometry)
  );
}

export function isSegmentFeatureCollection(
  value: unknown,
): value is SegmentFeatureCollection {
  if (!isRecord(value) || value.type !== "FeatureCollection" || "crs" in value) return false;
  return isNonEmptyArray(value.features) && value.features.every(isSegmentFeature);
}

/** Non-empty array whose every element satisfies `guard`. */
export function isNonEmptyArrayOf<T>(
  value: unknown,
  guard: (item: unknown) => item is T,
): value is T[] {
  return isNonEmptyArray(value) && value.every(guard);
}

export const isStationList = (value: unknown): value is Station[] =>
  isNonEmptyArrayOf(value, isStation);

export const isServicePatternList = (value: unknown): value is ServicePattern[] =>
  isNonEmptyArrayOf(value, isServicePattern);

export const isSegmentList = (value: unknown): value is Segment[] =>
  isNonEmptyArrayOf(value, isSegment);

export function isLineMetadata(value: unknown): value is LineMetadata {
  return isRecord(value) && isNonEmptyString(value.id) && isNonEmptyString(value.name) && isNonEmptyString(value.color);
}

/** v3 envelope; reject legacy arrays and unknown/duplicate line references. */
export function isServicesData(value: unknown): value is ServicesData {
  if (!isRecord(value) || !isNonEmptyArrayOf(value.lines, isLineMetadata) || !isServicePatternList(value.services)) return false;
  const ids = new Set(value.lines.map((line) => line.id));
  return ids.size === value.lines.length && value.services.every((service) => service.lineIds.every((id) => ids.has(id)));
}
