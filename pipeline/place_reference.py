"""Offline beach access fixture. No regional manifest or runtime integration."""

import json
import math
import re
from pathlib import Path
from tempfile import TemporaryDirectory

import config
import world_grid

DIMENSIONS = {"WIDTH": "widthM", "PATH": "pathM", "RUN": "runM", "RISE": "nominalRiseM"}
FIELDS = {"id", "crs", "owner", "worldXY", "direction", "source", *DIMENSIONS.values()}
SOURCE_FIELDS = {"path", "revision", "basis", "buceoXY"}
BEACH = "web/src/beach.js"


def _check_constants(record):
    """Read only literal assignments in the module header, including grouped consts."""
    header = (
        (config.REPO_ROOT / BEACH)
        .read_text(encoding="utf-8")
        .split("export function", 1)[0]
    )
    header = re.sub(r"//[^\n]*|/\*.*?\*/", "", header, flags=re.DOTALL)
    expected = {"START": record["source"]["buceoXY"], "DIR": record["direction"]}
    expected.update({name: record[key] for name, key in DIMENSIONS.items()})
    number = r"-?\d+(?:\.\d+)?"
    for name, value in expected.items():
        literal = (
            rf"\[\s*{number}\s*,\s*{number}\s*\]" if isinstance(value, list) else number
        )
        matches = re.findall(
            rf"(?:\bconst\s+|,\s*){name}\s*=\s*({literal})\s*(?=[,;])", header
        )
        if len(matches) != 1 or json.loads(matches[0]) != value:
            raise ValueError(f"Reference differs from {BEACH} constant {name}")


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def export_beach_access(record, tiles, destination):
    """Write one reference if its core tile occurs in a world_grid plan."""
    if (
        not isinstance(record, dict)
        or record.keys() != FIELDS
        or record.get("id") != "buceo-solano-beach-access"
        or record.get("crs") != world_grid.GRID["crs"]
    ):
        raise ValueError("Unexpected place or CRS")
    source = record.get("source")
    if (
        not isinstance(source, dict)
        or source.keys() != SOURCE_FIELDS
        or source["path"] != BEACH
        or not isinstance(source["revision"], str)
        or not re.fullmatch(r"[0-9a-f]{40}", source["revision"])
        or not isinstance(source["basis"], str)
        or not source["basis"].strip()
    ):
        raise ValueError("Invalid provenance")
    for pair in (record.get("worldXY"), source.get("buceoXY"), record.get("direction")):
        if not isinstance(pair, list) or len(pair) != 2 or not all(map(_number, pair)):
            raise ValueError("Expected a finite XY pair")
    if not math.isclose(math.hypot(*record["direction"]), 1, abs_tol=0.001):
        raise ValueError("Expected a near-unit direction")
    for key in DIMENSIONS.values():
        if not _number(record.get(key)) or record[key] <= 0:
            raise ValueError(f"Invalid {key}")

    _check_constants(record)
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
    with TemporaryDirectory(dir=destination.parent) as tmp:
        staged = Path(tmp) / "reference.json"
        staged.write_bytes((payload + "\n").encode("utf-8"))
        staged.replace(destination)
