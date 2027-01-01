from __future__ import annotations

import json
from pathlib import Path

import pytest

from scripts.data_pipeline import config
from scripts.data_pipeline.constraints import (
    ANY_PLATFORM,
    STATION_NUMBER_EVIDENCE_PATTERN,
    ConstraintError,
    parse_platform_selector,
    parse_route_recipe,
)
from scripts.data_pipeline.override_parsing import (
    parse_section_filters,
    parse_service_definition,
    parse_stops,
)
from scripts.data_pipeline.overrides import (
    LineRange,
    OverrideError,
    Overrides,
    Stop,
    check_station_numbers,
    expand_line_ranges,
    expand_ranges,
    is_iso_date,
    load_overrides,
    parse_line_ranges,
)
from scripts.data_pipeline.registry import parse_registry
from tests.data_pipeline.support import (
    CORE_FIXTURE_DIR,
    append_line,
    historical_baseline,
    rewrite,
)

EXPECTED_OUTER_LOOP = (
    "新橋 浜松町 田町 高輪ゲートウェイ 品川 大崎 五反田 目黒 恵比寿 渋谷 原宿 代々木 "
    "新宿 新大久保 高田馬場 目白 池袋 大塚 巣鴨 駒込 田端 西日暮里 日暮里 鶯谷 上野 "
    "御徒町 秋葉原 神田 東京 有楽町"
).split()

HISTORICAL_OVERRIDES_DIR = historical_baseline("data/overrides")
YAMANOTE_DIR = Path("services/jr-yamanote")
KEIYO_DIR = Path("services/jr-keiyo")
EXPECTED_CATALOG = json.loads(
    (HISTORICAL_OVERRIDES_DIR / "expected-catalog.json").read_text(encoding="utf-8")
)


def _stops(*numbers: str) -> tuple[Stop, ...]:
    return tuple(
        Stop(
            order=index,
            station_id=f"s{index}",
            station_number=number,
            platform_selector=ANY_PLATFORM,
        )
        for index, number in enumerate(numbers)
    )


# --- committed tables ------------------------------------------------------


def test_load_overrides_with_committed_tables_returns_outer_loop(
    committed_overrides: Overrides,
) -> None:
    registry = committed_overrides.registry.by_id()
    target = committed_overrides.target

    assert [registry[i].name for i in target.station_ids] == EXPECTED_OUTER_LOOP
    assert target.station_ids[0] == "shimbashi"
    assert target.id == "jr-yamanote"
    assert target.definition.direction_labels.forward == "外回り"
    assert committed_overrides.dataset.updated_at == "2026-10-15"
    assert committed_overrides.dataset.service_ids == tuple(
        service["id"] for service in EXPECTED_CATALOG["services"]
    )
    assert len(committed_overrides.registry.stations) == len(
        EXPECTED_CATALOG["stationIds"]
    )


def test_segment_lines_with_committed_mapping_covers_each_segment_once(
    committed_overrides: Overrides,
) -> None:
    lines = committed_overrides.target.segment_lines()

    assert len(lines) == 30
    assert lines[0] == "東海道線"  # 新橋 -> 浜松町
    assert lines[4] == "山手線"  # 品川 -> 大崎
    assert lines[19] == "山手線"  # 駒込 -> 田端
    assert lines[20] == "東北線"  # 田端 -> 西日暮里
    assert lines[27] == "東北線"  # 神田 -> 東京
    assert lines[28] == "東海道線"  # 東京 -> 有楽町
    assert lines[29] == "東海道線"  # 有楽町 -> 新橋


def test_load_overrides_with_core_fixture_returns_five_services() -> None:
    overrides = load_overrides(CORE_FIXTURE_DIR)
    registry = overrides.registry.by_id()

    assert len(overrides.registry.stations) == 67
    assert [s.id for s in overrides.services] == list(overrides.dataset.service_ids)
    assert [len(s.stops) for s in overrides.services] == [30, 22, 24, 10, 6]
    assert registry["asagaya"].name == "阿佐ケ谷"
    assert registry["asagaya"].n02_name == "阿佐ヶ谷"
    keihin = overrides.service("jr-keihin-tohoku")
    assert keihin.circular is False
    assert len(keihin.segment_lines()) == 21
    assert keihin.definition.endpoints is not None
    assert keihin.definition.endpoints.first == "area-boundary"


def test_legacy_optional_fields_preserve_defaults(
    committed_overrides: Overrides,
) -> None:
    service = committed_overrides.target
    stop = service.stops[0]
    registry_station = committed_overrides.registry.by_id()[stop.station_id]

    assert (
        service.effective_operator(committed_overrides.dataset)
        == committed_overrides.dataset.operator
    )
    assert (
        service.effective_n02_operator(committed_overrides.dataset)
        == committed_overrides.dataset.n02_operator
    )
    assert stop.original_name == ""
    assert stop.n02_name == ""
    assert stop.n02_operator == ""
    assert registry_station.aliases == ()
    assert registry_station.n02_operator == ""


def test_extended_scope_preserves_exact_catalogue(overrides_copy: Path) -> None:
    path = overrides_copy / config.DATASET_OVERRIDE_FILE
    dataset = json.loads(path.read_text(encoding="utf-8"))
    dataset["areaPrefectures"] = [*config.CAPITAL_REGION_PREFECTURES, "山梨県"]
    path.write_text(json.dumps(dataset, ensure_ascii=False), encoding="utf-8")
    services_path = overrides_copy / config.SERVICES_OVERRIDE_FILE
    services = json.loads(services_path.read_text(encoding="utf-8"))
    for service in services["services"]:
        service["areaPrefectures"] = list(config.CAPITAL_REGION_PREFECTURES)
    services_path.write_text(json.dumps(services, ensure_ascii=False), encoding="utf-8")
    parsed = load_overrides(overrides_copy).dataset

    assert parsed.area.prefectures == (
        *config.CAPITAL_REGION_PREFECTURES,
        "山梨県",
    )
    assert parsed.service_ids == tuple(
        item["id"] for item in EXPECTED_CATALOG["services"]
    )


def test_extended_scope_rejects_unapproved_prefecture(overrides_copy: Path) -> None:
    path = overrides_copy / config.DATASET_OVERRIDE_FILE
    dataset = json.loads(path.read_text(encoding="utf-8"))
    dataset["areaPrefectures"] = ["東京都", "沖縄県"]
    path.write_text(json.dumps(dataset, ensure_ascii=False), encoding="utf-8")

    with pytest.raises(OverrideError, match="supported railway prefectures"):
        load_overrides(overrides_copy)


def test_drawn_along_takes_the_lines_of_the_whole_track(
    installed_product_overrides: Overrides,
) -> None:
    services = installed_product_overrides
    along = services.service("jrw-special-rapid").definition.drawn_along

    assert along == ("jrw-hokuriku", "jrw-kyoto-kobe", "jrw-sanyo")
    assert services.service("jrw-hokuriku").definition.drawn_along == ()


@pytest.mark.parametrize("value", [[], ["jrw-sanyo", "jrw-sanyo"], [""], 1])
def test_drawn_along_rejects_a_malformed_list(
    overrides_copy: Path, value: object
) -> None:
    path = overrides_copy / config.SERVICES_OVERRIDE_FILE
    services = json.loads(path.read_text(encoding="utf-8"))
    services["services"][0]["drawnAlong"] = value
    path.write_text(json.dumps(services, ensure_ascii=False), encoding="utf-8")

    with pytest.raises(OverrideError, match="'drawnAlong' must"):
        load_overrides(overrides_copy)


@pytest.mark.parametrize("target", ["unknown-line", "own id"])
def test_drawn_along_must_name_another_service(
    overrides_copy: Path, target: str
) -> None:
    path = overrides_copy / config.SERVICES_OVERRIDE_FILE
    services = json.loads(path.read_text(encoding="utf-8"))
    service = services["services"][0]
    service["drawnAlong"] = service["id"] if target == "own id" else target
    path.write_text(json.dumps(services, ensure_ascii=False), encoding="utf-8")

    with pytest.raises(OverrideError, match="drawnAlong must name another service"):
        load_overrides(overrides_copy)


def test_service_scope_must_be_subset_of_dataset_area(overrides_copy: Path) -> None:
    path = overrides_copy / config.SERVICES_OVERRIDE_FILE
    services = json.loads(path.read_text(encoding="utf-8"))
    services["services"][0]["areaPrefectures"] = ["山梨県"]
    path.write_text(json.dumps(services, ensure_ascii=False), encoding="utf-8")

    with pytest.raises(OverrideError, match="areaPrefectures must be a subset"):
        load_overrides(overrides_copy)


def test_aliases_do_not_merge_station_ids(core_copy: Path) -> None:
    path = core_copy / config.REGISTRY_OVERRIDE_FILE
    import csv

    with path.open(encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        rows = list(reader)
        fields = [*(reader.fieldnames or ()), "aliases"]
    rows[0]["aliases"] = '["Shared Alias"]'
    rows[1]["aliases"] = '["Shared Alias"]'
    for row in rows[2:]:
        row["aliases"] = "[]"
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)

    registry = load_overrides(core_copy).registry
    assert len(registry.stations) == 67
    assert len(registry.ids) == len(set(registry.ids))
    assert registry.stations[0].aliases == ("Shared Alias",)
    assert registry.stations[1].aliases == ("Shared Alias",)


def test_optional_schema_rejects_explicit_empty_and_malformed_values(
    committed_overrides: Overrides,
) -> None:
    definition = committed_overrides.services[0].definition
    raw = {
        "id": definition.id,
        "kind": definition.kind,
        "lineIds": list(definition.line_ids),
        "name": definition.name,
        "color": definition.color,
        "circular": definition.circular,
        "directionLabels": {
            "forward": definition.direction_labels.forward,
            "backward": definition.direction_labels.backward,
        },
        "endpoints": None,
        "expectedStopCount": definition.expected_stop_count,
        "lengthRef": {
            "km": definition.length_ref.km,
            "toleranceKm": definition.length_ref.tolerance_km,
            "source": definition.length_ref.source,
        },
        "scopeSource": definition.scope_source,
        "operator": "",
    }
    with pytest.raises(OverrideError, match="non-empty string"):
        parse_service_definition(raw)

    registry_row = {
        "id": "station",
        "name": "駅",
        "n02_name": "駅",
        "prefecture": "東京都",
        "municipality": "市",
        "representative_service_id": "service",
        "aliases": "[1]",
    }
    with pytest.raises(OverrideError, match="JSON string array"):
        parse_registry([registry_row])

    route = (
        '{"lines":["A","B"],"operators":[],"joints":[[139.7,35.7]],"reason":"reviewed"}'
    )
    with pytest.raises(ConstraintError, match="operators must match lines"):
        parse_route_recipe(route, config.DEFAULT_CANDIDATE_SEARCH_BBOX)


def test_route_operator_list_rejects_row_operator_and_orphan_source_reason() -> None:
    route = json.dumps(
        {
            "lines": ["A", "B"],
            "operators": ["Operator A", "Operator B"],
            "joints": [[139.7, 35.7]],
            "reason": "Reviewed transition",
        }
    )
    row = {
        "from_id": "a",
        "to_id": "b",
        "n02_line": "",
        "via": "",
        "route": route,
        "n02_operator": "Ignored operator",
        "source_reason": "Reviewed source",
    }
    with pytest.raises(OverrideError, match="cannot be combined"):
        parse_line_ranges([row], "service")

    with pytest.raises(OverrideError, match="source_reason requires n02_operator"):
        parse_line_ranges(
            [{**row, "n02_operator": "", "source_reason": "orphan"}], "service"
        )

    stop = {
        "order": "0",
        "station_id": "a",
        "station_number": "",
        "platform_selector": "",
        "source_reason": "orphan",
    }
    with pytest.raises(OverrideError, match="source_reason requires n02_operator"):
        parse_stops([stop], "service")


def test_sections_operator_uses_existing_reason_without_source_reason() -> None:
    parsed = parse_section_filters(
        [
            {
                "n02_line": "L",
                "action": "deny",
                "section_key": "section-1",
                "reason": "Reviewed exclusion",
                "n02_operator": "Operator A",
            }
        ],
        "service",
        default_operator="Operator B",
    )

    assert parsed["Operator A", "L"].deny == frozenset({"section-1"})


# --- line ranges -------------------------------------------------------------


def test_expand_line_ranges_with_wrapping_range_assigns_across_start() -> None:
    ids = ("a", "b", "c", "d")
    ranges = (LineRange("a", "c", "X"), LineRange("c", "a", "Y"))

    assert expand_line_ranges(ids, ranges) == ("X", "X", "Y", "Y")


def test_expand_line_ranges_with_open_chain_maps_n_minus_one_pairs() -> None:
    ids = ("a", "b", "c", "d")
    ranges = (LineRange("a", "b", "X"), LineRange("b", "d", "Y"))

    assert expand_line_ranges(ids, ranges, circular=False) == ("X", "Y", "Y")


@pytest.mark.parametrize(
    ("ids", "ranges", "circular", "message"),
    [
        pytest.param(
            ("a", "b", "c"),
            (LineRange("c", "a", "X"),),
            False,
            "backward",
            id="backward-range-on-open-chain",
        ),
        pytest.param(
            ("a", "b", "c", "d"),
            (LineRange("a", "c", "X"),),
            True,
            "without an N02 line",
            id="gap-on-closed-chain",
        ),
        pytest.param(
            ("a", "b", "c"),
            (LineRange("a", "b", "X"),),
            False,
            r"without an N02 line mapping: \[1\]",
            id="gap-on-open-chain",
        ),
        pytest.param(
            ("a", "b", "c"),
            (LineRange("a", "c", "X"), LineRange("b", "a", "Y")),
            True,
            "mapped twice",
            id="overlap",
        ),
        pytest.param(
            ("a", "b"),
            (LineRange("a", "zzz", "X"),),
            True,
            "unknown station",
            id="unknown-station",
        ),
    ],
)
def test_expand_line_ranges_with_invalid_ranges_raises(
    ids: tuple[str, ...],
    ranges: tuple[LineRange, ...],
    circular: bool,
    message: str,
) -> None:
    with pytest.raises(OverrideError, match=message):
        expand_line_ranges(ids, ranges, circular)


def test_expand_ranges_with_via_on_single_pair_keeps_hints() -> None:
    via = ((139.7, 35.6),)
    ranges = (LineRange("a", "b", "X", via), LineRange("b", "c", "X"))

    expanded = expand_ranges(("a", "b", "c"), ranges, circular=False)

    assert expanded[0].via == via
    assert expanded[1].via == ()


def test_expand_ranges_with_via_on_multi_pair_range_raises() -> None:
    ranges = (LineRange("a", "c", "X", ((139.7, 35.6),)),)

    with pytest.raises(OverrideError, match="single-pair range"):
        expand_ranges(("a", "b", "c"), ranges, circular=False)


# --- station numbers (per-service ordering evidence) ------------------------


@pytest.mark.parametrize(
    "numbers, circular",
    [
        (("JK38", "JK37", "JK36"), False),
        (("JB03", "JB04", "JB05"), False),
        (("JY02", "JY01", "JY03"), True),
        (("", "", ""), False),
    ],
)
def test_check_station_numbers_with_consecutive_numbers_passes(
    numbers: tuple[str, ...], circular: bool
) -> None:
    check_station_numbers(_stops(*numbers), circular)


@pytest.mark.parametrize(
    "numbers, circular, message",
    [
        (("JB03", "JB05", "JB06"), False, "order broken after s0"),
        (("JB03", "JB04", "JB03"), False, "order broken after s1"),
        (("JY01", "JY02", "JY04"), True, "consecutive"),
        (("JB03", "JK04"), False, "mix prefixes"),
        (("JB03", ""), False, "invalid station number"),
        (("JB3", "JB4"), False, "invalid station number"),
    ],
)
def test_check_station_numbers_with_broken_order_raises(
    numbers: tuple[str, ...], circular: bool, message: str
) -> None:
    with pytest.raises(OverrideError, match=message):
        check_station_numbers(_stops(*numbers), circular)


def test_load_overrides_with_swapped_stations_raises(overrides_copy: Path) -> None:
    path = overrides_copy / YAMANOTE_DIR / config.STOPS_OVERRIDE_FILE
    rewrite(path, "5,osaki,JY24", "5,gotanda,JY23")
    rewrite(path, "6,gotanda,JY23", "6,osaki,JY24")

    with pytest.raises(OverrideError, match="station-number order broken"):
        load_overrides(overrides_copy)


def test_load_overrides_with_swapped_linear_stops_raises(core_copy: Path) -> None:
    path = core_copy / KEIYO_DIR / config.STOPS_OVERRIDE_FILE
    rewrite(path, "2,etchujima,JE03", "2,shiomi,JE04")
    rewrite(path, "3,shiomi,JE04", "3,etchujima,JE03")

    with pytest.raises(OverrideError, match="station-number order broken"):
        load_overrides(core_copy)


# --- registry / per-service tables -------------------------------------------


def test_load_overrides_with_non_kebab_id_raises(overrides_copy: Path) -> None:
    rewrite(
        overrides_copy / config.REGISTRY_OVERRIDE_FILE,
        "takanawa-gateway",
        "Takanawa_Gateway",
    )

    with pytest.raises(OverrideError, match="kebab-case"):
        load_overrides(overrides_copy)


def test_load_overrides_with_missing_station_raises(overrides_copy: Path) -> None:
    path = overrides_copy / YAMANOTE_DIR / config.STOPS_OVERRIDE_FILE
    lines = path.read_text(encoding="utf-8").splitlines()
    path.write_text("\n".join(lines[:-1]) + "\n", encoding="utf-8")

    with pytest.raises(OverrideError, match="expected 30 stations"):
        load_overrides(overrides_copy)


def test_load_overrides_with_missing_file_raises(tmp_path: Path) -> None:
    with pytest.raises(OverrideError, match="not found"):
        load_overrides(tmp_path)


def test_load_overrides_with_missing_column_raises(overrides_copy: Path) -> None:
    rewrite(
        overrides_copy / YAMANOTE_DIR / config.STOPS_OVERRIDE_FILE,
        ",platform_selector",
        "",
    )

    with pytest.raises(OverrideError, match="missing columns"):
        load_overrides(overrides_copy)


def test_load_overrides_with_unknown_stop_station_raises(core_copy: Path) -> None:
    rewrite(core_copy / KEIYO_DIR / config.STOPS_OVERRIDE_FILE, "shiomi", "nowhere")

    with pytest.raises(OverrideError, match="not an in-area registry station"):
        load_overrides(core_copy)


def test_load_overrides_with_unserved_registry_station_raises(
    overrides_copy: Path,
) -> None:
    append_line(
        overrides_copy / config.REGISTRY_OVERRIDE_FILE,
        "unserved,未収録駅,,東京都,品川区,jr-yamanote,",
    )

    with pytest.raises(OverrideError, match="served by no service"):
        load_overrides(overrides_copy)


def test_load_overrides_with_foreign_representative_raises(core_copy: Path) -> None:
    rewrite(
        core_copy / config.REGISTRY_OVERRIDE_FILE,
        "shiomi,潮見,,東京都,江東区,jr-keiyo",
        "shiomi,潮見,,東京都,江東区,jr-yamanote",
    )

    with pytest.raises(OverrideError, match="does not stop there"):
        load_overrides(core_copy)


def test_load_overrides_with_catalogue_mismatch_raises(core_copy: Path) -> None:
    rewrite(core_copy / config.DATASET_OVERRIDE_FILE, '    "jr-keiyo"\n', "")
    rewrite(core_copy / config.DATASET_OVERRIDE_FILE, '"jr-saikyo",', '"jr-saikyo"')

    with pytest.raises(OverrideError, match="reviewed catalogue"):
        load_overrides(core_copy)


def test_load_overrides_accepts_a_line_that_ends_at_the_start_station(
    installed_product_overrides: Overrides,
) -> None:
    line = installed_product_overrides.service("yurikamome")

    assert line.station_ids[0] == installed_product_overrides.dataset.start_station_id


def test_load_overrides_with_linear_service_without_endpoints_raises(
    core_copy: Path,
) -> None:
    rewrite(
        core_copy / config.SERVICES_OVERRIDE_FILE,
        '"endpoints": {\n        "first": "terminus",\n        "last": "area-boundary"\n      },',
        "",
    )

    with pytest.raises(OverrideError, match="needs 'endpoints'"):
        load_overrides(core_copy)


def test_load_overrides_with_unknown_endpoint_kind_raises(core_copy: Path) -> None:
    rewrite(
        core_copy / config.SERVICES_OVERRIDE_FILE,
        '"first": "terminus"',
        '"first": "dead-end"',
    )

    with pytest.raises(OverrideError, match="endpoint kind"):
        load_overrides(core_copy)


def test_load_overrides_with_duplicate_offset_exception_raises(core_copy: Path) -> None:
    path = core_copy / config.OFFSET_EXCEPTIONS_OVERRIDE_FILE
    append_line(path, "jr-keiyo,tokyo,600,duplicate row")

    with pytest.raises(OverrideError, match="duplicate offset exception"):
        load_overrides(core_copy)


def test_load_overrides_with_offset_exception_for_unserved_stop_raises(
    core_copy: Path,
) -> None:
    append_line(
        core_copy / config.OFFSET_EXCEPTIONS_OVERRIDE_FILE,
        "jr-keiyo,shimbashi,600,not a keiyo stop",
    )

    with pytest.raises(OverrideError, match="does not stop at"):
        load_overrides(core_copy)


def test_load_overrides_with_platform_selector_parses_it(core_copy: Path) -> None:
    path = core_copy / Path(config.SERVICES_OVERRIDE_DIR) / "jr-chuo-sobu-local"
    rewrite(
        path / config.STOPS_OVERRIDE_FILE, "6,okubo,JB09,", "6,okubo,JB09,group=003604"
    )

    service = load_overrides(core_copy).service("jr-chuo-sobu-local")

    assert service.stops[6].platform_selector == parse_platform_selector("group=003604")


def test_load_overrides_with_bad_platform_selector_raises(core_copy: Path) -> None:
    path = core_copy / Path(config.SERVICES_OVERRIDE_DIR) / "jr-chuo-sobu-local"
    rewrite(
        path / config.STOPS_OVERRIDE_FILE, "6,okubo,JB09,", "6,okubo,JB09,colour=red"
    )

    with pytest.raises(OverrideError, match="bad platform selector"):
        load_overrides(core_copy)


def test_load_overrides_with_section_constraints_builds_filter(core_copy: Path) -> None:
    key = "139.70000 35.60000~139.70100 35.60100#0123abcd"
    (core_copy / KEIYO_DIR / config.SECTION_CONSTRAINTS_OVERRIDE_FILE).write_text(
        f"n02_line,action,section_key,reason\n京葉線,deny,{key},test\n",
        encoding="utf-8",
    )

    service = load_overrides(core_copy).service("jr-keiyo")

    assert service.section_filter("京葉線").deny == frozenset({key})
    assert service.section_filter("東北線").is_open


def test_load_overrides_with_section_constraint_on_unmapped_line_raises(
    core_copy: Path,
) -> None:
    (core_copy / KEIYO_DIR / config.SECTION_CONSTRAINTS_OVERRIDE_FILE).write_text(
        "n02_line,action,section_key,reason\n東北線,deny,1.0 2.0~3.0 4.0,test\n",
        encoding="utf-8",
    )

    with pytest.raises(OverrideError, match="unmapped lines"):
        load_overrides(core_copy)


# --- dates -----------------------------------------------------------------


@pytest.mark.parametrize("value", ["2026-10-11", "2024-02-29", "2000-01-01"])
def test_is_iso_date_with_valid_date_returns_true(value: str) -> None:
    assert is_iso_date(value) is True


@pytest.mark.parametrize(
    "value",
    [
        "2026-13-01",
        "2026-02-30",
        "2026/10/11",
        "20261011",
        "2026-1-1",
        "",
        None,
        20261011,
    ],
)
def test_is_iso_date_with_malformed_value_returns_false(value: object) -> None:
    assert is_iso_date(value) is False


@pytest.mark.parametrize("value", ["2026-13-01", "2026/10/11", ""])
def test_load_overrides_with_malformed_updated_at_raises(
    overrides_copy: Path, value: str
) -> None:
    updated_at = json.loads(
        (overrides_copy / config.DATASET_OVERRIDE_FILE).read_text(encoding="utf-8")
    )["updatedAt"]
    rewrite(
        overrides_copy / config.DATASET_OVERRIDE_FILE,
        f'"updatedAt": "{updated_at}"',
        f'"updatedAt": "{value}"',
    )

    with pytest.raises(OverrideError, match="updatedAt"):
        load_overrides(overrides_copy)


def test_load_overrides_without_updated_at_raises(overrides_copy: Path) -> None:
    updated_at = json.loads(
        (overrides_copy / config.DATASET_OVERRIDE_FILE).read_text(encoding="utf-8")
    )["updatedAt"]
    rewrite(
        overrides_copy / config.DATASET_OVERRIDE_FILE,
        f'  "updatedAt": "{updated_at}",\n',
        "",
    )

    with pytest.raises(OverrideError, match="updatedAt"):
        load_overrides(overrides_copy)


@pytest.mark.parametrize(
    "number", ["JY29", "G01", "TS-01", "m05", "SI01", "A1", "11", "NK06-1"]
)
def test_station_number_evidence_pattern_accepts_frozen_operator_formats(
    number: str,
) -> None:
    assert STATION_NUMBER_EVIDENCE_PATTERN.fullmatch(number)


@pytest.mark.parametrize(
    "number", ["ABC01", "A", "JY029", "JY 29", "NK06-", "NK06-12", "-1"]
)
def test_station_number_evidence_pattern_rejects_malformed_numbers(
    number: str,
) -> None:
    assert STATION_NUMBER_EVIDENCE_PATTERN.fullmatch(number) is None


def test_platform_selector_rejects_clause_joined_with_pipe() -> None:
    with pytest.raises(ConstraintError, match="contains '='"):
        parse_platform_selector("line=12号線大江戸線|code=004310")
