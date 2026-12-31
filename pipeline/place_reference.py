"""Offline beach access fixture. No regional manifest or runtime integration."""

import json
import math

import config
import world_grid


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def export_beach_access(record, tiles, destination):
    """Write one reference if its core tile occurs in a world_grid plan."""
    if (
        record.get("id") != "buceo-solano-beach-access"
        or record.get("crs") != world_grid.GRID["crs"]
    ):
        raise ValueError("Unexpected place or CRS")
    source = record.get("source")
    if (
        not isinstance(source, dict)
        or not source.get("revision")
        or not source.get("path")
    ):
        raise ValueError("Missing provenance")
    for pair in (record.get("worldXY"), source.get("buceoXY"), record.get("direction")):
        if not isinstance(pair, list) or len(pair) != 2 or not all(map(_number, pair)):
            raise ValueError("Expected a finite XY pair")
    if not math.isclose(math.hypot(*record["direction"]), 1, abs_tol=0.001):
        raise ValueError("Expected a near-unit direction")
    for key in ("widthM", "pathM", "runM", "nominalRiseM"):
        if not _number(record.get(key)) or record[key] <= 0:
            raise ValueError(f"Invalid {key}")

    x, y = record["worldXY"]
    west, south, east, north = config.BBOX
    local = [x - (west + east) / 2, y - (south + north) / 2]
    if math.dist(local, source["buceoXY"]) > 0.01:
        raise ValueError("Inconsistent Buceo anchor")
    index = world_grid.tile_at(x, y)
    owner = world_grid.tile_id(*index)
    if owner != record.get("owner"):
        raise ValueError("Inconsistent tile owner")

    # Halo coverage provides context only. Repeated visits must not duplicate the site.
    rows = []
    if any(tile["id"] == owner for tile in tiles):
        x0, y0, _, _ = world_grid.tile_bounds(*index)
        rows.append({**record, "tileXY": [round(x - x0, 6), round(y - y0, 6)]})
    payload = json.dumps(rows, sort_keys=True, allow_nan=False, ensure_ascii=False)
    destination.write_bytes((payload + "\n").encode("utf-8"))
