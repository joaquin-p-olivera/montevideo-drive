"""Plan or stage the named rectangular regional batches on the permanent grid."""
import argparse
import json
import logging
from pathlib import Path

import lidar_catalog as lc
import world_grid as grid

SPEC = grid.ROOT / "architecture/regional-batches.json"


def select_region(region, spec=SPEC, project=None):
    data = json.loads(Path(spec).read_text())
    if data.get("schemaVersion") != 1 or data.get("gridCrs") != grid.GRID["crs"]:
        raise ValueError("Incompatible regional batch specification")
    item = data["regions"][region]
    raw = item["indices"]
    if not raw or len(raw) > 16 or any(len(i) != 2 or any(type(v) is not int for v in i) for i in raw):
        raise ValueError("Invalid regional indices")
    indices = set(map(tuple, raw))
    xs, ys = zip(*indices)
    if len(indices) != len(raw) or len(indices) != (max(xs)-min(xs)+1)*(max(ys)-min(ys)+1):
        raise ValueError("A regional batch must be unique and rectangular")
    # A landmark locates the batch; it does not recenter or move the grid.
    bounds = grid.tile_bounds(min(xs), min(ys))[:2] + grid.tile_bounds(max(xs), max(ys))[2:]
    result = {"id": region, "label": item["label"], "indices": [list(i) for i in sorted(indices)],
              "bounds": bounds, "areaM2": len(indices) * grid.SIZE ** 2}
    if "landmark" in item:
        landmark = item["landmark"]
        if project is None:
            from pyproj import Transformer
            project = Transformer.from_crs("EPSG:4326", grid.GRID["crs"], always_xy=True).transform
        x, y = project(*landmark["wgs84"])
        if not (bounds[0] <= x < bounds[2] and bounds[1] <= y < bounds[3]):
            raise ValueError("Landmark outside its fixed region")
        result["landmark"] = {**landmark, "projectedXY": [x, y],
                              "tile": grid.tile_id(*grid.tile_at(x, y))}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["plan", "download"])
    parser.add_argument("--region", required=True)
    parser.add_argument("--catalog", type=Path, default=lc.DEFAULT_CATALOG)
    parser.add_argument("--cache-dir", type=Path, default=lc.DEFAULT_CACHE)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    selection = select_region(args.region)
    plan = lc.source_plan(lc.read_catalog(args.catalog), indices=selection["indices"])
    plan["region"] = selection
    if args.action == "download":
        plan = lc.stage(plan, args.cache_dir)
    lc.write_json(args.out, plan)
    print(json.dumps({"region": selection, "sourceSheets": [s["id"] for s in plan["sources"]],
                      "sectors": [{"id": t["id"], "status": t["status"]} for t in plan["tiles"]]}, indent=2))


if __name__ == "__main__":
    main()
