"""Plan tile coverage in EPSG:5382. Does not download or regenerate assets."""
import argparse
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GRID = json.loads((ROOT / "architecture/world-grid.json").read_text())
ANCHOR = GRID["anchor"]
SIZE = GRID["tileSizeMeters"]
HALO = GRID["processingHaloMeters"]


def tile_at(x, y):
    """Half-open ownership: west/south inclusive, east/north exclusive."""
    if not math.isfinite(x) or not math.isfinite(y):
        raise ValueError("Coordinates must be finite")
    return (math.floor((x - ANCHOR[0]) / SIZE),
            math.floor((y - ANCHOR[1]) / SIZE))


def tile_id(ix, iy):
    return f"x{ix}_y{iy}"


def tile_bounds(ix, iy):
    x, y = ANCHOR[0] + ix * SIZE, ANCHOR[1] + iy * SIZE
    return [x, y, x + SIZE, y + SIZE]


def plan(bbox):
    """Return a plan, not a manifest of downloadable/ready tiles.

    Full tiles cover the requested extent; intersectionBounds describes only
    the overlap with the request. Processing uses a halo for edge context.
    """
    if len(bbox) != 4 or not all(math.isfinite(v) for v in bbox):
        raise ValueError("Expected four finite EPSG:5382 bounding coordinates")
    x0, y0, x1, y1 = bbox
    if x0 >= x1 or y0 >= y1:
        raise ValueError("BBOX must have positive area")
    ix0, iy0 = tile_at(x0, y0)
    ix1 = math.ceil((x1 - ANCHOR[0]) / SIZE)
    iy1 = math.ceil((y1 - ANCHOR[1]) / SIZE)
    if (ix1 - ix0) * (iy1 - iy0) > 100_000:
        raise ValueError("Plan exceeds 100,000 tiles; check CRS and extent")
    tiles = []
    for iy in range(iy0, iy1):
        for ix in range(ix0, ix1):
            west, south, east, north = tile_bounds(ix, iy)
            tiles.append({
                "id": tile_id(ix, iy),
                "index": [ix, iy],
                "bounds": [west, south, east, north],
                "intersectionBounds": [max(west, x0), max(south, y0),
                                       min(east, x1), min(north, y1)],
                "processingBounds": [west - HALO, south - HALO,
                                     east + HALO, north + HALO],
                "status": "planned",
            })
    return {"grid": GRID, "requestedBounds": list(bbox),
            "kind": "tile-plan", "tiles": tiles}


def main():
    import config
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bbox", type=float, nargs=4, default=config.BBOX,
                        metavar=("WEST", "SOUTH", "EAST", "NORTH"))
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    result = json.dumps(plan(args.bbox), indent=2) + "\n"
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(result)
    else:
        print(result, end="")


if __name__ == "__main__":
    main()
