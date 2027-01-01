"""The published document of one reviewed service."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from scripts.data_pipeline.override_models import ServiceOverrides


def service_document(
    service: ServiceOverrides,
    operator: str,
    platforms: Mapping[str, Sequence[float]],
) -> dict[str, Any]:
    """v3 service metadata; ``platforms`` maps each stop to its lon/lat point."""
    definition = service.definition
    document: dict[str, Any] = {
        "id": service.id,
        "name": definition.name,
        "operator": operator,
        "kind": definition.kind,
        "lineIds": list(definition.line_ids),
        "stationIds": list(service.station_ids),
        "circular": definition.circular,
        "color": definition.color,
        "directionLabels": {
            "forward": definition.direction_labels.forward,
            "backward": definition.direction_labels.backward,
        },
        "platformCoordinates": {
            station_id: list(platforms[station_id])
            for station_id in service.station_ids
        },
    }
    if definition.endpoints is not None:
        document["endpoints"] = {
            "first": definition.endpoints.first,
            "last": definition.endpoints.last,
        }
    return document
