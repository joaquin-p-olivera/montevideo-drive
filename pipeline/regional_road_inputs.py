"""Fetch bounded regional road survey inputs without publishing imagery."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import logging
from pathlib import Path

from regional_world import encoded, index_of, require
from regional_road_survey import checked
from world_grid import GRID, tile_bounds


def acquire_clouds(cells, folder):
    import lidar_catalog as lidar
    import regional_area as area
    plan = lidar.source_plan(lidar.fetch_catalog(), indices=cells)
    require(all(t["status"] == "sources-planned" for t in plan["tiles"]), "Missing LiDAR coverage")
    cache = folder/"sheets"
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(lambda sheet: lidar.download(sheet, cache/sheet["filename"]), plan["sources"]))
    report = area.run(lidar.stage(plan, cache), cache, folder/"area", write_cloud=True)
    require(all(s["status"] == "terrain-prepared" for s in report["sectors"]) and
            all(s["passed"] for s in report["seams"]), "Invalid terrain or seam")


def acquire_signs(cells, folder):
    from pyproj import Transformer
    from survey_signs import mapillary
    transform = Transformer.from_crs(GRID["crs"], 4326, always_xy=True)
    # Fetch only vector tiles touching selected sectors, deduplicated by tile and feature.
    bounds = [transform.transform_bounds(*tile_bounds(x, y)) for x, y in cells]
    try:
        rows = sorted(mapillary(bounds), key=lambda row: str(row["id"]))
    except Exception as exc:
        raise RuntimeError(f"Mapillary survey failed ({type(exc).__name__})") from None
    (folder/"signs.json").write_bytes(encoded(rows))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--streets", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--signs", action="store_true")
    parser.add_argument("--start", type=int, default=0)
    parser.add_argument("--count", type=int, default=0)
    args = parser.parse_args()
    plan = checked(args.streets/"streets.json", "street-context-review")
    cells = sorted(index_of(t["id"]) for t in plan["tiles"])
    require(0 <= args.start < len(cells) and 0 <= args.count <= 12, "Invalid survey window")
    args.out.mkdir(exist_ok=True, parents=True)
    if args.signs:
        acquire_signs(cells, args.out)
    if args.count:
        window = cells[args.start:args.start+args.count]
        logging.info("Acquiring LiDAR for %s", window)
        acquire_clouds(window, args.out)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
