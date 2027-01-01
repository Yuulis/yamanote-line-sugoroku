"""Publish several reviewed services as one line with branches (Issue #261).

The tables in ``data/overrides`` stay split: each part is routed, measured and
validated as its own service. ``branched_services.json`` names the parts of a
line and its courses, the through trains a passenger can board. ``merge`` turns
the documents of the parts into those of the line; ``split`` turns a published
bundle back, so every check of the parts still runs on it. Segment and feature
ids keep the part they come from: players' records refer to them.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from typing import Any

from pyproj import Transformer

from scripts.data_pipeline import config
from scripts.data_pipeline.documents import service_document
from scripts.data_pipeline.override_models import (
    BranchedService,
    Course,
    CourseLeg,
    Overrides,
    ServiceOverrides,
)
from scripts.data_pipeline.override_parsing import ENDPOINT_KINDS
from scripts.data_pipeline.registry import OverrideError
from scripts.data_pipeline.topology import station_pairs

# Two parts may use different platforms of the station where they meet. The line
# publishes the first part's, and its geometry is led there over this distance.
MAX_JOINT_GAP_M = 50.0
MIN_PARTS = 2

_TO_METRIC = Transformer.from_crs(config.OUTPUT_CRS, config.METRIC_CRS, always_xy=True)

Documents = dict[str, Any]


def _fields(raw: Any, keys: set[str], where: str) -> dict[str, Any]:
    if not isinstance(raw, dict) or set(raw) != keys:
        raise OverrideError(f"{where} must have exactly {', '.join(sorted(keys))}")
    return raw


def _texts(raw: Mapping[str, Any], keys: Sequence[str], where: str) -> None:
    for key in keys:
        if not isinstance(raw[key], str) or not raw[key].strip():
            raise OverrideError(f"{where} {key} must be a non-empty string")


def _items(raw: Any, where: str) -> list[Any]:
    if not isinstance(raw, list) or not raw:
        raise OverrideError(f"{where} must be a non-empty array")
    return raw


def _parse_leg(raw: Any, where: str) -> CourseLeg:
    row = _fields(raw, {"serviceId", "direction", "from", "to"}, f"{where} leg")
    _texts(row, ("serviceId", "from", "to"), f"{where} leg")
    if type(row["direction"]) is not int or row["direction"] not in (1, -1):
        raise OverrideError(f"{where} leg direction must be 1 or -1")
    return CourseLeg(row["serviceId"], row["direction"], row["from"], row["to"])


def _parse_course(raw: Any, where: str) -> Course:
    row = _fields(raw, {"direction", "label", "end", "legs"}, f"{where} course")
    _texts(row, ("label", "end"), f"{where} course")
    if type(row["direction"]) is not int or row["direction"] == 0:
        raise OverrideError(f"{where} course direction must be a non-zero integer")
    if row["end"] not in ENDPOINT_KINDS:
        raise OverrideError(f"{where} course end is unknown: {row['end']}")
    legs = tuple(_parse_leg(leg, where) for leg in _items(row["legs"], f"{where} legs"))
    return Course(row["direction"], row["label"], row["end"], legs)


def parse_branched_services(raw: Any) -> tuple[BranchedService, ...]:
    where = config.BRANCHED_SERVICES_OVERRIDE_FILE
    envelope = _fields(raw, {"services"}, where)
    services: list[BranchedService] = []
    for item in _items(envelope["services"], where):
        row = _fields(item, {"id", "name", "members", "courses"}, f"{where} service")
        _texts(row, ("id", "name"), f"{where} service")
        members = _items(row["members"], f"{row['id']} members")
        if not all(isinstance(member, str) for member in members):
            raise OverrideError(f"{row['id']} members must be service ids")
        courses = _items(row["courses"], f"{row['id']} courses")
        services.append(
            BranchedService(
                row["id"],
                row["name"],
                tuple(members),
                tuple(_parse_course(course, row["id"]) for course in courses),
            )
        )
    return tuple(services)


def _leg_stops(leg: CourseLeg, part: ServiceOverrides, where: str) -> list[str]:
    ids = list(part.station_ids)
    if leg.direction == -1:
        ids.reverse()
    if leg.from_id not in ids or leg.to_id not in ids:
        raise OverrideError(f"{where} leg leaves {part.id}")
    start = ids.index(leg.from_id)
    # On a loop the run may pass the seam, or go once around to its own start.
    ahead = [*ids[start + 1 :], *(ids[: start + 1] if part.circular else [])]
    if leg.to_id not in ahead:
        raise OverrideError(f"{where} leg runs against its direction on {part.id}")
    return [leg.from_id, *ahead[: ahead.index(leg.to_id) + 1]]


def course_stops(course: Course, overrides: Overrides, where: str) -> list[str]:
    stops: list[str] = []
    for leg in course.legs:
        run = _leg_stops(leg, overrides.service(leg.service_id), where)
        if stops and stops[-1] != run[0]:
            raise OverrideError(
                f"{where} course {course.direction} has a gap at {run[0]}"
            )
        stops.extend(run[1:] if stops else run)
    return stops


def merged_stops(branched: BranchedService, overrides: Overrides) -> list[str]:
    """Every stop once: the parts in order, each in its own stop order."""
    return list(
        dict.fromkeys(
            station_id
            for member in branched.members
            for station_id in overrides.service(member).station_ids
        )
    )


def _sections(branched: BranchedService, overrides: Overrides) -> list[tuple[str, str]]:
    return [
        pair
        for member in branched.members
        for part in (overrides.service(member),)
        for pair in station_pairs(part.station_ids, part.circular)
    ]


def _check_rides(
    branched: BranchedService,
    runs: Sequence[tuple[Course, list[str]]],
    stops: Sequence[str],
) -> None:
    """At every stop there is a train, and no two different ones look the same."""
    for station_id in stops:
        labels: dict[tuple[str, ...], str] = {}
        for course, run in runs:
            if station_id in run[:-1]:
                labels.setdefault(tuple(run[run.index(station_id) :]), course.label)
        if not labels:
            raise OverrideError(f"{branched.id} has no course leaving {station_id}")
        if len(set(labels.values())) != len(labels):
            raise OverrideError(
                f"{branched.id} has two courses labelled alike at {station_id}"
            )


def check_branched_services(overrides: Overrides) -> None:
    known = {service.id for service in overrides.services}
    used: set[str] = set()
    for branched in overrides.branched_services:
        where = branched.id
        members = branched.members
        if len(members) < MIN_PARTS or not set(members) <= known:
            raise OverrideError(f"{where} needs at least two known services")
        if len(set(members)) != len(members) or used & set(members):
            raise OverrideError(f"{where} uses a service twice")
        used |= set(members)
        if where in known and where != members[0]:
            raise OverrideError(f"{where} takes the id of another service")
        if overrides.dataset.target_service_id in members:
            raise OverrideError(f"{where} must not contain the target service")
        parts = [overrides.service(member) for member in members]
        if (
            len(
                {
                    (part.effective_operator(overrides.dataset), part.definition.kind)
                    for part in parts
                }
            )
            != 1
        ):
            raise OverrideError(f"{where} mixes operators or service kinds")
        if len({course.direction for course in branched.courses}) != len(
            branched.courses
        ):
            raise OverrideError(f"{where} numbers two courses alike")
        if any(
            leg.service_id not in members
            for course in branched.courses
            for leg in course.legs
        ):
            raise OverrideError(f"{where} has a course outside its parts")
        sections = _sections(branched, overrides)
        if len({frozenset(pair) for pair in sections}) != len(sections):
            raise OverrideError(f"{where} has a section twice")
        runs = [
            (course, course_stops(course, overrides, where))
            for course in branched.courses
        ]
        ridden = {pair for _, run in runs for pair in zip(run, run[1:], strict=False)}
        # Trains may ride round a loop one way only: that still leads to every stop.
        missing = [
            pair
            for part in parts
            for a, b in station_pairs(part.station_ids, part.circular)
            for pair in ((a, b), (b, a))
            if pair not in ridden
            and not (pair[::-1] in ridden and _leads_to(ridden, *pair))
        ]
        if missing:
            raise OverrideError(
                f"{where} has no course over {missing[0][0]} -> {missing[0][1]}"
            )
        _check_rides(branched, runs, merged_stops(branched, overrides))


def _leads_to(ridden: set[tuple[str, str]], start: str, goal: str) -> bool:
    """Whether trains take a player from one stop to another, changes included."""
    seen = {start}
    todo = [start]
    while todo:
        here = todo.pop()
        todo += (found := {b for a, b in ridden if a == here} - seen)
        seen |= found
    return goal in seen


def _metres(a: Sequence[float], b: Sequence[float]) -> float:
    start = _TO_METRIC.transform(a[0], a[1])
    end = _TO_METRIC.transform(b[0], b[1])
    return math.dist(start, end)


def merged_service_document(
    branched: BranchedService,
    overrides: Overrides,
    platforms: Mapping[str, Sequence[float]],
) -> Documents:
    """The published line; ``platforms`` gives one point for each of its stops."""
    main = overrides.service(branched.members[0])
    return {
        "id": branched.id,
        "name": branched.name,
        "operator": main.effective_operator(overrides.dataset),
        "kind": main.definition.kind,
        "lineIds": list(main.definition.line_ids),
        "stationIds": merged_stops(branched, overrides),
        "circular": False,
        "color": main.definition.color,
        "platformCoordinates": {
            station_id: list(platforms[station_id])
            for station_id in merged_stops(branched, overrides)
        },
        "courses": [
            {
                "direction": course.direction,
                "label": course.label,
                "stationIds": course_stops(course, overrides, branched.id),
                "end": course.end,
            }
            for course in branched.courses
        ],
    }


def merge_presentation(
    presentation: Mapping[str, Any], overrides: Overrides
) -> Documents:
    """One UI group per line, in the colour of its first part's group."""
    by_member = _by_member(overrides)
    groups: list[Documents] = []
    seen: set[str] = set()
    for group in presentation["lineGroups"]:
        branched = by_member.get(group["serviceIds"][0])
        if branched is None:
            groups.append(group)
        elif branched.id not in seen:
            seen.add(branched.id)
            groups.append(
                {
                    **group,
                    "id": branched.id,
                    "name": branched.name,
                    "serviceIds": [branched.id],
                }
            )
    names: list[Documents] = []
    for row in presentation["serviceStopNames"]:
        branched = by_member.get(row["serviceId"])
        merged = row if branched is None else {**row, "serviceId": branched.id}
        if merged not in names:
            names.append(merged)
    return {**presentation, "lineGroups": groups, "serviceStopNames": names}


def _by_member(overrides: Overrides) -> dict[str, BranchedService]:
    return {
        member: branched
        for branched in overrides.branched_services
        for member in branched.members
    }


def published_lines(overrides: Overrides) -> list[Documents]:
    """Line metadata without the lines of the later parts."""
    names: dict[str, str] = {}
    hidden: set[str] = set()
    for branched in overrides.branched_services:
        kept, *later = (
            overrides.service(member).definition.line_ids for member in branched.members
        )
        names[kept[0]] = branched.name
        hidden |= {line_id for ids in later for line_id in ids if line_id not in kept}
    return [
        {"id": line.id, "name": names.get(line.id, line.name), "color": line.color}
        for line in overrides.lines
        if line.id not in hidden
    ]


def _joined(
    feature: Mapping[str, Any], joints: set[str], platforms: Mapping[str, list[float]]
) -> list[list[float]]:
    """The geometry of a section, led to the line's platform where the parts meet."""
    line = list(feature["geometry"]["coordinates"])
    start, end = feature["properties"]["from"], feature["properties"]["to"]
    if start in joints and line[0] != platforms[start]:
        line.insert(0, list(platforms[start]))
    if end in joints and line[-1] != platforms[end]:
        line.append(list(platforms[end]))
    return line


def _merged_platforms(
    branched: BranchedService, documents: Mapping[str, Documents]
) -> tuple[dict[str, list[float]], set[str]]:
    """One point per stop, and the stops where a later part had another one."""
    platforms: dict[str, list[float]] = {}
    moved: set[str] = set()
    for member in branched.members:
        for station_id, point in documents[member]["platformCoordinates"].items():
            known = platforms.setdefault(station_id, point)
            if _metres(known, point) > MAX_JOINT_GAP_M:
                raise ValueError(
                    f"{branched.id} parts are too far apart at {station_id}"
                )
            if known != point:
                moved.add(station_id)
    return platforms, moved


def merge(
    services: Mapping[str, Any],
    segments: Sequence[Documents],
    geojson: Mapping[str, Any],
    overrides: Overrides,
) -> tuple[Documents, list[Documents], Documents]:
    """Documents of the parts -> documents of the published lines."""
    by_member = _by_member(overrides)
    documents = {document["id"]: document for document in services["services"]}
    merged: dict[str, Documents] = {}
    joints: dict[str, set[str]] = {}
    for branched in overrides.branched_services:
        platforms, joints[branched.id] = _merged_platforms(branched, documents)
        merged[branched.id] = merged_service_document(branched, overrides, platforms)

    published: list[Documents] = []
    for document in services["services"]:
        branched = by_member.get(document["id"])
        if branched is None:
            published.append(document)
        elif document["id"] == branched.members[0]:
            published.append(merged[branched.id])

    features: list[Documents] = []
    for feature in geojson["features"]:
        branched = by_member.get(feature["properties"]["serviceId"])
        if branched is None:
            features.append(feature)
            continue
        line = merged[branched.id]
        features.append(
            {
                **feature,
                "properties": {
                    **feature["properties"],
                    "serviceId": branched.id,
                    "lineId": line["lineIds"][0],
                },
                "geometry": {
                    **feature["geometry"],
                    "coordinates": _joined(
                        feature, joints[branched.id], line["platformCoordinates"]
                    ),
                },
            }
        )
    return (
        {"lines": published_lines(overrides), "services": published},
        [
            {**item, "serviceId": by_member[item["serviceId"]].id}
            if item["serviceId"] in by_member
            else item
            for item in segments
        ],
        {**geojson, "features": features},
    )


def _part_of(
    identifier: Any, service_id: Any, by_member: Mapping[str, BranchedService]
) -> str | None:
    """The part an id of a published line comes from; ids start with it."""
    part = identifier.split(":")[0] if isinstance(identifier, str) else ""
    branched = by_member.get(part)
    return part if branched is not None and branched.id == service_id else None


def _split_segments(segments: Any, by_member: Mapping[str, BranchedService]) -> Any:
    if not isinstance(segments, list):
        return segments
    result: list[Any] = []
    for raw in segments:
        part = (
            _part_of(raw.get("id"), raw.get("serviceId"), by_member)
            if isinstance(raw, dict)
            else None
        )
        result.append(raw if part is None else {**raw, "serviceId": part})
    return result


def _split_features(geojson: Any, overrides: Overrides) -> Any:
    if not isinstance(geojson, dict) or not isinstance(geojson.get("features"), list):
        return geojson
    by_member = _by_member(overrides)
    features: list[Any] = []
    for raw in geojson["features"]:
        row = raw.get("properties") if isinstance(raw, dict) else None
        if not isinstance(row, dict):
            features.append(raw)
            continue
        part = _part_of(raw.get("id"), row.get("serviceId"), by_member)
        if part is None:
            features.append(raw)
            continue
        line_id = overrides.service(by_member[part].members[0]).definition.line_ids[0]
        own = overrides.service(part).definition.line_ids[0]
        line = own if row.get("lineId") == line_id else row.get("lineId")
        properties = {**row, "serviceId": part, "lineId": line}
        features.append({**raw, "properties": properties})
    return {**geojson, "features": features}


def split(
    services: Any, segments: Any, geojson: Any, overrides: Overrides
) -> tuple[Any, Any, Any, list[str]]:
    """A published bundle -> documents of the parts, and what is wrong with its lines.

    The parts get their reviewed metadata back, so only what the bundle itself
    holds (platforms, segments, geometry) is left for the later checks. A
    malformed document is returned as it is: those checks report it.
    """
    if not overrides.branched_services:
        return services, segments, geojson, []
    if not isinstance(services, dict) or not isinstance(services.get("services"), list):
        return services, segments, geojson, []
    errors: list[str] = []
    if services.get("lines") != published_lines(overrides):
        errors.append("services.json lines differ from the merged lines")
    raw_by_id = {
        raw.get("id"): raw for raw in services["services"] if isinstance(raw, dict)
    }
    by_member = _by_member(overrides)
    parts: dict[str, Documents] = {}
    for branched in overrides.branched_services:
        raw = raw_by_id.get(branched.id, {})
        platforms = raw.get("platformCoordinates")
        stops = merged_stops(branched, overrides)
        if not isinstance(platforms, dict) or set(platforms) != set(stops):
            errors.append(f"service {branched.id} platforms differ from its stops")
            continue
        if raw != merged_service_document(branched, overrides, platforms):
            errors.append(f"service {branched.id} differs from its reviewed courses")
        for member in branched.members:
            part = overrides.service(member)
            parts[member] = service_document(
                part, part.effective_operator(overrides.dataset), platforms
            )
    # The parts stand where the reviewed tables list them, not where the line does.
    line_ids = {branched.id for branched in overrides.branched_services}
    published = [
        raw
        for raw in services["services"]
        if not isinstance(raw, dict) or raw.get("id") not in line_ids
    ]
    ordered: list[Any] = []
    for service in overrides.services:
        if service.id not in by_member:
            ordered.extend(published[:1])
            published = published[1:]
        elif service.id in parts:
            ordered.append(parts[service.id])
    documents = {
        "lines": [
            {"id": line.id, "name": line.name, "color": line.color}
            for line in overrides.lines
        ],
        "services": [*ordered, *published],
    }
    return (
        documents,
        _split_segments(segments, by_member),
        _split_features(geojson, overrides),
        errors,
    )
