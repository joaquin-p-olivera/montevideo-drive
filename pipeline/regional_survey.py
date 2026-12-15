"""Survey candidate sectors with official vector evidence before costly reconstruction.

This is a planning hint, not a LiDAR mesh quality certificate. No source assets
are modified, and missing features never become synthetic land.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json

from shapely import STRtree, box, make_valid
from shapely.geometry import shape
import lidar_catalog as lc
import regional_wfs as rw
import world_grid as grid

LAYERS = ("parcels", "streets", "sidewalks", "trees", "lamps")


def measure(tiles, layers):
    indexes = {}
    for key in LAYERS:
        shapes = [make_valid(shape(f["geometry"])) for f in layers[key]["features"] if f.get("geometry")]
        indexes[key] = (shapes, STRtree(shapes))
    result = []
    for tile in tiles:
        core = box(*tile["bounds"])
        evidence = {}
        for key, (shapes, tree) in indexes.items():
            hits = [shapes[i].intersection(core) for i in tree.query(core, predicate="intersects")]
            evidence[key] = {"features": len(hits), "areaM2": round(sum(g.area for g in hits), 2),
                             "lengthM": round(sum(g.length for g in hits), 2)}
        result.append({"id": tile["id"], "index": tile["index"], "bounds": tile["bounds"],
                       "sourceStatus": tile["status"], "sourceSheets": tile["sourceSheets"],
                       "evidence": evidence})
    return result


def survey(catalog, bounds):
    x, y, ex, ey = bounds
    if not (x < ex and y < ey and (ex-x)*(ey-y) <= 256):
        raise ValueError("Survey requires 1–256 candidate sectors")
    cells = [(i,j) for i in range(x,ex) for j in range(y,ey)]
    plan = lc.source_plan(catalog, indices=cells)
    bbox = grid.tile_bounds(x,y)[:2] + grid.tile_bounds(ex-1,ey-1)[2:]
    def fetch(key):
        return key, rw.fetch_layer(*rw.LAYERS[key], bbox)
    with ThreadPoolExecutor(max_workers=3) as pool:
        layers = dict(pool.map(fetch, LAYERS))
    return {"kind": "regional-urban-survey", "grid": grid.GRID, "bounds": bbox,
            "candidateTiles": len(cells), "layers": {k: len(v["features"]) for k,v in layers.items()},
            "tiles": measure(plan["tiles"], layers)}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--indices", nargs=4, type=int, required=True, metavar=("X","Y","EX","EY"))
    p.add_argument("--catalog", type=Path, default=lc.DEFAULT_CATALOG)
    p.add_argument("--out", type=Path, required=True)
    a = p.parse_args()
    report = survey(lc.read_catalog(a.catalog), a.indices)
    lc.write_json(a.out, report)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
