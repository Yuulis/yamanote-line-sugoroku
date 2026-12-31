"""No railway line of the seven prefectures is missing without a written reason."""

from pathlib import Path

import pytest

from scripts.data_pipeline import line_coverage
from scripts.data_pipeline.line_coverage import LineStation, check_coverage
from tests.data_pipeline._local_inputs import requires_raw_n02

RIDDEN = {("JR", "山手線")}
STOPS = {("JR", "新橋")}
SHIMBASHI = LineStation("JR", "山手線", "新橋")


def test_a_served_station_needs_no_row():
    assert check_coverage([SHIMBASHI], RIDDEN, STOPS, set()).ok


@pytest.mark.parametrize(
    "missing",
    [
        LineStation("JR", "山手線", "品川"),
        LineStation("JR", "海岸線", "新橋"),
        LineStation("私鉄", "山手線", "新橋"),
    ],
)
def test_a_station_neither_served_nor_listed_is_reported(missing: LineStation):
    report = check_coverage([SHIMBASHI, missing], RIDDEN, STOPS, set())

    assert report.unexplained == (missing,)
    assert not report.ok


def test_a_row_explains_one_station_or_the_whole_line():
    closed = LineStation("JR", "山手線", "品川")
    cable = [LineStation("私鉄", "鋼索線", name) for name in ("山麓", "山頂")]

    report = check_coverage(
        [closed, *cable], RIDDEN, STOPS, {closed, LineStation("私鉄", "鋼索線", "")}
    )

    assert report.ok


def test_a_row_for_nothing_is_reported():
    row = LineStation("JR", "山手線", "新橋")

    report = check_coverage([SHIMBASHI], RIDDEN, STOPS, {row})

    assert report.unused_rows == (row,)
    assert not report.ok


def test_a_row_without_a_reason_is_refused(tmp_path: Path):
    path = tmp_path / "left_out.csv"
    path.write_text(
        "n02_operator,n02_line,station,reason\nJR,山手線,品川,\n", encoding="utf-8"
    )

    with pytest.raises(ValueError, match="needs a reason"):
        line_coverage.load_left_out(path)


@requires_raw_n02()
def test_every_line_of_the_seven_prefectures_is_served_or_listed():
    report = line_coverage.run()

    assert report.unexplained == ()
    assert report.unused_rows == ()
    assert report.checked > 2_000
