"""Lines published from several reviewed services (Issue #261)."""

from __future__ import annotations

import copy
import dataclasses
import json
from typing import Any

import pytest

from scripts.data_pipeline import branched, config
from scripts.data_pipeline.override_models import Overrides
from scripts.data_pipeline.registry import OverrideError
from scripts.data_pipeline.validate import Dataset


@pytest.fixture(scope="module")
def table() -> dict[str, Any]:
    path = config.DEFAULT_OVERRIDES_DIR / config.BRANCHED_SERVICES_OVERRIDE_FILE
    return json.loads(path.read_text(encoding="utf-8"))


def _line(table: dict[str, Any], line_id: str) -> dict[str, Any]:
    return copy.deepcopy(
        next(line for line in table["services"] if line["id"] == line_id)
    )


def _check(line: dict[str, Any], overrides: Overrides) -> None:
    parsed = branched.parse_branched_services({"services": [line]})
    branched.check_branched_services(
        dataclasses.replace(overrides, branched_services=parsed)
    )


def _split(dataset: Dataset, overrides: Overrides, **changed: Any) -> tuple[Any, ...]:
    return branched.split(
        changed.get("services", dataset.services),
        changed.get("segments", dataset.segments),
        changed.get("geojson", dataset.geojson),
        overrides,
    )


def test_every_reviewed_line_passes_its_checks(
    table: dict[str, Any], installed_product_overrides: Overrides
) -> None:
    lines = branched.parse_branched_services(table)

    branched.check_branched_services(installed_product_overrides)

    assert lines == installed_product_overrides.branched_services
    assert len(lines) == 14
    assert sum(len(line.members) - 1 for line in lines) == 18


def test_oedo_course_runs_through_the_junction_twice(
    installed_product_overrides: Overrides,
) -> None:
    oedo = next(
        line
        for line in installed_product_overrides.branched_services
        if line.id == "toei-oedo"
    )
    inbound = next(course for course in oedo.courses if course.direction == -4)

    stops = branched.course_stops(inbound, installed_product_overrides, oedo.id)

    assert stops[0] == "toei-hikarigaoka"
    assert stops[-1] == "toei-tochomae"
    assert len(stops) == 39
    assert len(branched.merged_stops(oedo, installed_product_overrides)) == 38


def test_yukarigaoka_trains_run_round_the_loop_one_way_only(
    installed_product_overrides: Overrides,
) -> None:
    line = next(
        line
        for line in installed_product_overrides.branched_services
        if line.id == "yukarigaoka"
    )
    runs = [
        branched.course_stops(course, installed_product_overrides, line.id)
        for course in line.courses
    ]

    ridden = {pair for run in runs for pair in zip(run, run[1:], strict=False)}

    assert ("yukarigaoka-koen", "yukarigaoka-joshidai") in ridden
    assert ("yukarigaoka-ino", "yukarigaoka-koen") in ridden
    assert ("yukarigaoka-joshidai", "yukarigaoka-koen") not in ridden


def test_port_liner_trains_ride_back_from_the_loop_one_way_only(
    table: dict[str, Any], installed_product_overrides: Overrides
) -> None:
    line = _line(table, "kobe-portliner")
    parsed = branched.parse_branched_services({"services": [line]})[0]
    runs = {
        course.direction: branched.course_stops(
            course, installed_product_overrides, line["id"]
        )
        for course in parsed.courses
    }
    loop = ("shimin-hiroba", "minami-koen", "naka-futo", "kita-futo", "naka-koen")

    assert runs[2][3 : 3 + 2 + len(loop)] == ["naka-koen", "minatojima", *loop]
    assert runs[2][0] == runs[2][-1] == "sannomiya"


def test_check_rejects_a_branch_that_is_ridden_one_way_and_not_back(
    table: dict[str, Any], installed_product_overrides: Overrides
) -> None:
    line = _line(table, "chiba-monorail")
    line["courses"] = [c for c in line["courses"] if c["direction"] != -2]

    with pytest.raises(OverrideError, match="has no course over"):
        _check(line, installed_product_overrides)


def test_check_rejects_a_loop_section_without_any_train(
    table: dict[str, Any], installed_product_overrides: Overrides
) -> None:
    line = _line(table, "yukarigaoka")
    round_trip = next(c for c in line["courses"] if c["direction"] == 1)
    round_trip["legs"] = round_trip["legs"][:1]

    with pytest.raises(OverrideError, match="no course over yukarigaoka-koen"):
        _check(line, installed_product_overrides)


@pytest.mark.parametrize(
    ("raw", "message"),
    [
        ([], "must have exactly"),
        ({"services": []}, "must be a non-empty array"),
        ({"services": [{"id": "a"}]}, "must have exactly"),
    ],
    ids=["not-an-object", "empty", "missing-fields"],
)
def test_parse_rejects_a_malformed_table(raw: Any, message: str) -> None:
    with pytest.raises(OverrideError, match=message):
        branched.parse_branched_services(raw)


@pytest.mark.parametrize(
    ("field", "value", "message"),
    [
        ("direction", 0, "non-zero integer"),
        ("direction", True, "non-zero integer"),
        ("label", " ", "label must be a non-empty string"),
        ("end", "somewhere", "course end is unknown"),
        ("legs", [], "must be a non-empty array"),
    ],
)
def test_parse_rejects_a_malformed_course(
    table: dict[str, Any], field: str, value: Any, message: str
) -> None:
    line = _line(table, "jr-nambu")
    line["courses"][0][field] = value

    with pytest.raises(OverrideError, match=message):
        branched.parse_branched_services({"services": [line]})


@pytest.mark.parametrize(
    ("members", "message"),
    [
        (["jr-nambu"], "at least two known services"),
        (["jr-nambu", "no-such-service"], "at least two known services"),
        (["jr-nambu", "jr-nambu"], "uses a service twice"),
        (["jr-nambu-branch", "jr-nambu"], "takes the id of another service"),
        (["jr-nambu", "jr-yamanote"], "must not contain the target service"),
        (["jr-nambu", "tokyu-meguro"], "mixes operators or service kinds"),
    ],
)
def test_check_rejects_unsuitable_parts(
    table: dict[str, Any],
    installed_product_overrides: Overrides,
    members: list[str],
    message: str,
) -> None:
    line = _line(table, "jr-nambu")
    line["members"] = members

    with pytest.raises(OverrideError, match=message):
        _check(line, installed_product_overrides)


def test_check_rejects_a_section_without_a_course(
    table: dict[str, Any], installed_product_overrides: Overrides
) -> None:
    line = _line(table, "jr-nambu")
    line["courses"] = [c for c in line["courses"] if c["direction"] != -2]

    with pytest.raises(OverrideError, match="no course over"):
        _check(line, installed_product_overrides)


def test_check_rejects_two_rides_a_passenger_cannot_tell_apart(
    table: dict[str, Any], installed_product_overrides: Overrides
) -> None:
    line = _line(table, "jr-nambu")
    for course in line["courses"]:
        if course["direction"] in (1, 2):
            course["label"] = "立川方面"

    with pytest.raises(OverrideError, match="jr-nambu"):
        _check(line, installed_product_overrides)


def test_check_rejects_a_leg_against_its_direction(
    table: dict[str, Any], installed_product_overrides: Overrides
) -> None:
    line = _line(table, "jr-nambu")
    line["courses"][0]["legs"][0]["direction"] = -1

    with pytest.raises(OverrideError, match="runs against its direction"):
        _check(line, installed_product_overrides)


def test_split_gives_the_reviewed_services_back(
    installed_product_dataset: Dataset, installed_product_overrides: Overrides
) -> None:
    services, segments, geojson, errors = _split(
        installed_product_dataset, installed_product_overrides
    )

    assert errors == []
    ids = [service["id"] for service in services["services"]]
    assert ids == [service.id for service in installed_product_overrides.services]
    assert {s["serviceId"] for s in segments} == set(ids)
    assert all(s["id"].split(":")[0] == s["serviceId"] for s in segments)
    assert {f["properties"]["serviceId"] for f in geojson["features"]} <= set(ids)


def test_merging_the_parts_again_gives_the_published_bundle(
    installed_product_dataset: Dataset, installed_product_overrides: Overrides
) -> None:
    services, segments, geojson, _ = _split(
        installed_product_dataset, installed_product_overrides
    )

    merged = branched.merge(services, segments, geojson, installed_product_overrides)

    assert merged == (
        installed_product_dataset.services,
        installed_product_dataset.segments,
        installed_product_dataset.geojson,
    )


def test_split_reports_a_changed_course(
    installed_product_dataset: Dataset, installed_product_overrides: Overrides
) -> None:
    services = copy.deepcopy(installed_product_dataset.services)
    oedo = next(s for s in services["services"] if s["id"] == "toei-oedo")
    oedo["courses"][0]["label"] = "別の方面"

    *_, errors = _split(
        installed_product_dataset, installed_product_overrides, services=services
    )

    assert errors == ["service toei-oedo differs from its reviewed courses"]


def test_split_reports_a_missing_line_and_changed_metadata(
    installed_product_dataset: Dataset, installed_product_overrides: Overrides
) -> None:
    services = copy.deepcopy(installed_product_dataset.services)
    services["services"] = [
        s for s in services["services"] if s["id"] != "jr-musashino"
    ]
    services["lines"][0]["color"] = "#000000"

    *_, errors = _split(
        installed_product_dataset, installed_product_overrides, services=services
    )

    assert errors == [
        "services.json lines differ from the merged lines",
        "service jr-musashino platforms differ from its stops",
    ]


def test_split_leaves_a_segment_of_the_wrong_line_for_the_later_checks(
    installed_product_dataset: Dataset, installed_product_overrides: Overrides
) -> None:
    segments = copy.deepcopy(installed_product_dataset.segments)
    index = next(i for i, s in enumerate(segments) if s["serviceId"] == "toei-oedo")
    segments[index]["serviceId"] = "jr-nambu"

    _, split_segments, _, _ = _split(
        installed_product_dataset, installed_product_overrides, segments=segments
    )

    assert split_segments[index]["serviceId"] == "jr-nambu"


def test_merge_leads_the_track_to_the_platform_of_the_line_where_parts_meet(
    installed_product_dataset: Dataset, installed_product_overrides: Overrides
) -> None:
    tsurumi = next(
        s
        for s in installed_product_dataset.services["services"]
        if s["id"] == "jr-tsurumi"
    )
    feature = next(
        f
        for f in installed_product_dataset.geojson["features"]
        if f["id"] == "jr-tsurumi-umishibaura:asano~shin-shibaura"
    )

    ends = (
        feature["geometry"]["coordinates"][0],
        feature["geometry"]["coordinates"][-1],
    )
    assert tsurumi["platformCoordinates"]["asano"] in ends


def test_merge_rejects_parts_whose_platforms_are_far_apart(
    installed_product_dataset: Dataset, installed_product_overrides: Overrides
) -> None:
    services, segments, geojson, _ = _split(
        installed_product_dataset, installed_product_overrides
    )
    services = copy.deepcopy(services)
    branch = next(s for s in services["services"] if s["id"] == "jr-nambu-branch")
    branch["platformCoordinates"]["shitte"][0] += 0.001

    with pytest.raises(ValueError, match="too far apart at shitte"):
        branched.merge(services, segments, geojson, installed_product_overrides)


def test_presentation_shows_one_group_per_line(
    installed_product_overrides: Overrides,
) -> None:
    reviewed = installed_product_overrides.dataset.ui_presentation
    assert reviewed is not None

    merged = branched.merge_presentation(reviewed, installed_product_overrides)

    assert len(merged["lineGroups"]) == 258
    oedo = next(group for group in merged["lineGroups"] if group["id"] == "toei-oedo")
    assert (oedo["name"], oedo["serviceIds"]) == ("大江戸線", ["toei-oedo"])
    known = {group["id"] for group in merged["lineGroups"]}
    assert {row["serviceId"] for row in merged["serviceStopNames"]} <= known
