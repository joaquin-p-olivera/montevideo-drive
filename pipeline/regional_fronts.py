"""Index street fronts once per geometry dependency set. Never mutate the input catalog."""
import argparse
from collections import Counter
import logging
from pathlib import Path
import tempfile
import time

import numpy as np
import shapely

import regional_adaptive_recovery as recovery
import regional_archive
import regional_facades
from regional_fronts_geometry import Scene
from regional_fronts_report import report
import regional_mapillary
from regional_world import GRID, VERTICAL, digest, encoded, read, require
from world_grid import tile_bounds

LOG = logging.getLogger(__name__)


def geometry_recipe():
    modules = ["regional_fronts_geometry", "facade_photos", "regional_mapillary",
               "regional_pbr", "regional_seams", "regional_facades", "regional_world", "world_grid"]
    code = [digest(Path(__file__).with_name(m+".py").read_bytes()) for m in modules]
    return digest(encoded([code, shapely.__version__, shapely.geos_version_string, np.__version__]))


def compatible_geometry(recipe):
    current = geometry_recipe()
    # The only detector dependency changed between the certified 300- and
    # 304-sector builds was the error message in regional_seams.reconcile
    # (#281). Pin both complete recipes, including the numerical libraries.
    # Any later recipe change requires an exact match or a fresh index.
    return current == recipe or (current, recipe) == (
        "7e94689bec3e391c163653b7a0b51f17f5672cbdae137a451a00985d60ba8daa",
        "9a39eb3d4459f29b06316e6312f3764495e9e230ac5fae5ee680d4eecb500f2d",
    )


def cached(scene, tile, recipe, cache, generation=None):
    key, nearby = scene.dependencies(tile, recipe)
    if generation:
        sid = tile["id"]
        rows = generation.resolve("geometry", sid, {"scene": key}, lambda: scene.inspect(tile, nearby))
        require([r["id"] for r in rows] == sorted(tile["buildingIds"]), "Invalid cached ownership")
        return rows, sid not in generation.changes["geometry"]
    path = cache/(key+".json")
    if path.is_file():
        try:
            result = read(path)
            rows = result["rows"]
            if (result["key"] == key and result["checksum"] == digest(encoded([key, rows]))
                    and [r["id"] for r in rows] == sorted(tile["buildingIds"])):
                return rows, True
        except (ValueError, KeyError, TypeError):
            pass
        LOG.warning("Rebuilding invalid cache entry for %s", tile["id"])
    rows = scene.inspect(tile, nearby)
    body = {"key": key, "rows": rows, "checksum": digest(encoded([key, rows]))}
    with tempfile.TemporaryDirectory(dir=cache) as tmp:
        pending = Path(tmp)/"pending"
        pending.write_bytes(encoded(body))
        pending.replace(path)
    return rows, False


def plan(tiles, source):
    # The existing survey accepts at most twelve owner tiles per call.
    unobserved = [t for t in tiles if t["missingPhotos"]]
    # Unvisited tiles first, even when a dense but poorly photographed pilot
    # still has a large number of gaps after several attempts.
    ordered = sorted(unobserved, key=lambda t: (t["surveyed"], -t["missingPhotos"], t["id"]))
    jobs = []
    for index in range(0, len(ordered), 12):
        batch = ordered[index:index+12]
        jobs.append({"tiles": [t["id"] for t in batch],
                     "missingPhotos": sum(t["missingPhotos"] for t in batch),
                     "priorRevision": source})
    return jobs


def inventory(scene, revision, cache, out, prior=None, generation=None):
    measured = regional_mapillary.previous(prior, revision, scene.buildings) if prior is not None else {}
    checks = recovery.validated_checks(prior) if prior else {}
    source = prior["revision"] if prior is not None else None
    surveyed = {t["tile"] for t in prior["tiles"]} if prior else set()
    cache.mkdir(parents=True, exist_ok=True)
    recipe = geometry_recipe()
    summary = Counter(buildings=0, buildingsWithFronts=0, fronts=0, measuredTints=0, missingPhotos=0)
    excluded, candidates = Counter(), Counter()
    entries, seen = [], set()
    reused = 0
    for tile in scene.tiles:
        sid = tile["id"]
        bounds = tile_bounds(*tile["index"])
        require(tile["bounds"] == bounds and tile["origin"] == [*bounds[:2], 0], "Invalid sector frame")
        rows, hit = cached(scene, tile, recipe, cache, generation)
        reused += hit
        observations = {w["wallId"]: w for w in measured.get(sid, []) if w["frontage"] == "likely-street"}
        totals = Counter(buildings=len(rows), buildingsWithFronts=0, fronts=0, measuredTints=0, missingPhotos=0)
        for row in rows:
            excluded.update(row["excluded"])
            totals["buildingsWithFronts"] += bool(row["fronts"])
            for front in row["fronts"]:
                wid = front["wallId"]
                require(wid not in seen and wid == digest(encoded([row["id"], front["endpoints"]]))[:24],
                        "Duplicate or mismatched wall")
                seen.add(wid)
                totals["fronts"] += 1
                photo = observations.get(wid)
                if photo is None:
                    totals["missingPhotos"] += 1
                    continue
                require(photo["buildingId"] == row["id"] and photo["endpoints"] == front["endpoints"],
                        "Wrong wall observation")
                front["appearance"] = {k: photo[k] for k in ("estimatedMaterial", "tintSRGB", "confidence")}
                if wid in checks:
                    front["appearance"]["confidence"] = "higher"
                front["candidates"] = photo.get("openings", [])
                candidates.update(x["kind"] for x in front["candidates"])
                totals["measuredTints"] += 1
        body = encoded({"id": sid, "bounds": bounds, "origin": tile["origin"], "buildings": rows})
        (out/(sid+".json")).write_bytes(body)
        entries.append({"id": sid, "sha256": digest(body), "surveyed": sid in surveyed, **totals})
        summary.update(totals)
        if len(entries) % 25 == 0:
            LOG.info("Scanned %d sectors, reused %d", len(entries), reused)
    require(summary["buildings"] == len(scene.buildings), "Incomplete owner coverage")
    result = {"kind": "regional-front-index", "schemaVersion": 1, "worldRevision": revision,
              "crs": GRID["crs"], "verticalReference": VERTICAL, "recipe": recipe,
              "observationRevision": source, "tiles": entries, "totals": dict(summary),
              "excludedSegments": dict(excluded), "openingCandidates": dict(candidates),
              "surveyJobs": plan(entries, source)}
    result["revision"] = digest(encoded(result))
    (out/"index.json").write_bytes(encoded(result))
    return result, reused


def build(root, revision, cache, out, prior=None, *, generation=None):
    start = time.monotonic()
    require(not out.exists(), "Choose a new output directory")
    regional_archive.verify_world(root, revision)
    catalog = read(root/"world.json")
    scene = Scene(root, catalog["tiles"], regional_facades.owned(catalog, root))
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        folder = Path(tmp)/"fronts"
        folder.mkdir()
        result, reused = inventory(scene, revision, cache, folder, prior, generation)
        report(folder, result)
        folder.rename(out)
    LOG.info("Reused %d/%d sectors in %.2f s. %s", reused, len(scene.tiles), time.monotonic()-start,
             result["totals"])
    return result, reused


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("world", "cache", "out", "observations"):
        parser.add_argument("--"+name, type=Path, required=name != "observations")
    parser.add_argument("--revision", required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    build(args.world, args.revision, args.cache, args.out,
          read(args.observations) if args.observations else None)
