"""Check that no railway line of Kanto or of 京阪神 was forgotten.

Every N02 station in a window around either area (N02 names no prefecture)
must be served by the catalogue or be listed, with its reason, in
``data/n02_left_out.csv``. A row without a station leaves out the whole line.

Run it with ``uv run python -m scripts.data_pipeline.line_coverage``.
"""

from __future__ import annotations

import csv
import json
import sys
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

from scripts.data_pipeline import config
from scripts.data_pipeline.override_loading import load_overrides
from scripts.data_pipeline.override_models import Overrides
from scripts.data_pipeline.registry import normalize_station_name

LEFT_OUT_PATH = config.REPO_ROOT / "data" / "n02_left_out.csv"
# West, south, east, north.
WINDOWS = (
    # The mainland of 茨城, 栃木, 群馬, 埼玉, 千葉, 東京 and 神奈川. Their islands have no railway.
    (138.39, 34.89, 140.89, 37.16),
    # 京阪神 from 姫路 to 草津 and from 和歌山 to 鞍馬. The lines that run out of it are served to their termini.
    (134.64, 34.2, 136.0, 35.13),
)


@dataclass(frozen=True, order=True)
class LineStation:
    operator: str
    line: str
    name: str  # normalised


@dataclass(frozen=True)
class CoverageReport:
    checked: int
    unexplained: tuple[LineStation, ...]
    unused_rows: tuple[LineStation, ...]

    @property
    def ok(self) -> bool:
        return not self.unexplained and not self.unused_rows


def window_stations(path: Path) -> set[LineStation]:
    """The N02 stations with a platform inside a window."""
    found = set()
    for feature in json.loads(path.read_text(encoding="utf-8"))["features"]:
        lon, lat = feature["geometry"]["coordinates"][0]
        if any(w <= lon <= e and s <= lat <= n for w, s, e, n in WINDOWS):
            values = feature["properties"]
            found.add(
                LineStation(
                    values[config.ATTR_OPERATOR],
                    values[config.ATTR_LINE],
                    normalize_station_name(values[config.ATTR_STATION_NAME]),
                )
            )
    return found


def load_left_out(path: Path) -> set[LineStation]:
    """The reviewed rows; an empty ``name`` stands for the whole line."""
    with path.open(encoding="utf-8", newline="") as file:
        rows = list(csv.DictReader(file))
    for row in rows:
        if not row["reason"].strip():
            raise ValueError(f"{path}: {row} needs a reason")
    return {
        LineStation(
            row["n02_operator"],
            row["n02_line"],
            normalize_station_name(row["station"]),
        )
        for row in rows
    }


def served(overrides: Overrides) -> tuple[set[tuple[str, str]], set[tuple[str, str]]]:
    """The N02 lines that are ridden and the N02 stations that are stops, each with its operator."""
    dataset = overrides.dataset
    registry = {station.id: station for station in overrides.registry.stations}
    lines: set[tuple[str, str]] = set()
    stations: set[tuple[str, str]] = set()
    for service in overrides.services:
        for item in service.line_ranges:
            operators = service.range_operators(item, dataset)
            lines.update(zip(operators, item.route_lines, strict=True))
        for stop in service.stops:
            station = registry[stop.station_id]
            target = service.resolve_stop(
                stop, station, dataset, station.n02_operator or dataset.n02_operator
            )
            stations.add((target.source_operator, target.match_name))
    return lines, stations


def check_coverage(
    found: Iterable[LineStation],
    lines: set[tuple[str, str]],
    stations: set[tuple[str, str]],
    left_out: set[LineStation],
) -> CoverageReport:
    used: set[LineStation] = set()
    unexplained = []
    checked = 0
    for item in found:
        checked += 1
        if (item.operator, item.line) in lines and (
            item.operator,
            item.name,
        ) in stations:
            continue
        rows = {item, LineStation(item.operator, item.line, "")} & left_out
        used |= rows
        if not rows:
            unexplained.append(item)
    return CoverageReport(
        checked, tuple(sorted(unexplained)), tuple(sorted(left_out - used))
    )


def run(
    raw_dir: Path = config.DEFAULT_RAW_DIR,
    overrides_dir: Path = config.DEFAULT_OVERRIDES_DIR,
    left_out_path: Path = LEFT_OUT_PATH,
) -> CoverageReport:
    lines, stations = served(load_overrides(overrides_dir))
    found = window_stations(raw_dir / config.RAW_STATION_FILE)
    return check_coverage(found, lines, stations, load_left_out(left_out_path))


def main() -> int:
    report = run()
    print(f"stations checked: {report.checked}")
    for item in report.unexplained:
        print(f"neither served nor listed: {item.operator} {item.line} {item.name}")
    for item in report.unused_rows:
        print(
            f"listed for nothing: {item.operator} {item.line} {item.name or '(whole line)'}"
        )
    print("OK" if report.ok else "FAILED")
    return 0 if report.ok else 1


if __name__ == "__main__":
    sys.exit(main())
