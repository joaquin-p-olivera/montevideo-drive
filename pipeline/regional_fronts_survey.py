"""Run one bounded Mapillary job from a front index and retain all earlier owner sectors."""
import argparse
import logging
import os
from pathlib import Path

import regional_archive
import regional_facades
import regional_mapillary as survey
from regional_fronts import compatible_geometry
from regional_pbr_context import verify
from regional_world import GRID, digest, encoded, read, require


def run(root, revision, index, prior, token, job=0, take=2, limit=24):
    verify(index, "regional-front-index")
    source = prior["revision"] if prior is not None else None
    require(index["worldRevision"] == revision and compatible_geometry(index["recipe"])
            and index["observationRevision"] == source, "Stale survey queue")
    require(0 <= job < len(index["surveyJobs"]) and 1 <= take <= 12 and 1 <= limit <= 100, "Invalid job")
    selected = index["surveyJobs"][job]["tiles"][:take]
    regional_archive.verify_world(root, revision)
    catalog = read(root/"world.json")
    tiles = {t["id"]: t for t in catalog["tiles"]}
    require(selected and len(set(selected)) == len(selected) and set(selected) <= tiles.keys(), "Invalid tiles")
    buildings = regional_facades.owned(catalog, root)
    cached = survey.previous(prior, revision, buildings) if prior is not None else {}
    result = {"kind": "regional-wall-observations", "schemaVersion": 1, "worldRevision": revision,
              "crs": GRID["crs"], "source": "Mapillary", "priorRevision": source,
              "tiles": [], "walls": [], "buildings": []}
    if prior:
        result["tiles"] = [t for t in prior["tiles"] if t["tile"] not in selected]
        for name in ("walls", "buildings"):
            result[name] = [x for x in prior[name] if buildings[x["buildingId"]][0]["owner"] not in selected]
    for sid in selected:
        report, walls, rows = survey.process(root, tiles, buildings, sid, limit, token, cached.get(sid, []))
        result["tiles"].append(report)
        result["walls"].extend(walls)
        result["buildings"].extend(rows)
    result["revision"] = digest(encoded(result))
    survey.previous(result, revision, buildings)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("world", "index", "out", "observations"):
        parser.add_argument("--"+name, type=Path, required=name != "observations")
    parser.add_argument("--revision", required=True)
    parser.add_argument("--job", type=int, default=0)
    parser.add_argument("--take", type=int, default=2)
    parser.add_argument("--limit", type=int, default=24)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    require(not args.out.exists(), "Use a new output file")
    report = run(args.world, args.revision, read(args.index/"index.json"),
                 read(args.observations) if args.observations else None,
                 os.environ.pop("MAPILLARY_ACCESS_TOKEN"), args.job, args.take, args.limit)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("xb") as dest:
        dest.write(encoded(report))
