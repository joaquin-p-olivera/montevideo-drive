"""Build isolated replacement packages from a municipal monitor artifact."""
import argparse
from collections import Counter
import logging
from pathlib import Path
import tempfile

import lidar_catalog as lidar
import regional_archive as archive
from regional_compose import compose
import regional_municipal as monitor
import regional_municipal_sources as sources
from regional_pbr_context import verify
import regional_refresh_sources as inputs
from regional_props import LAYERS as PROP_LAYERS
from regional_world import encoded, read, require

# Only these views are consumed by the raw terrain, urban and prop generators.
REBUILD = {"lidar", "parcels", "blocks", "green", "streets", "sidewalks", "rambla_sidewalks",
           *PROP_LAYERS}


def load_monitor(folder):
    snapshot, changes, queue = [read(folder/(name+".json")) for name in ("snapshot", "changes", "queue")]
    ids = monitor.scope(tiles=snapshot["tiles"])
    require(snapshot["lidarMode"] in ("header", "full"), "Invalid LiDAR check mode")
    monitor.check_previous(snapshot, ids, snapshot["lidarMode"])
    verify(changes, "regional-municipal-changes")
    require(changes["snapshot"] == snapshot["revision"] and changes["sectors"] == len(ids)
            and changes["lidarMode"] == snapshot["lidarMode"]
            and changes["baseline"] == (changes["previous"] is None)
            and not (changes["baseline"] and changes["changes"])
            and changes["totals"] == dict(Counter(c["change"] for c in changes["changes"])),
            "Mismatched municipal changes")
    for c in changes["changes"]:
        require(c["after"] == snapshot["layers"][c["layer"]].get(c["id"])
                and c["before"] != c["after"], "Change does not match the current snapshot")
    require(queue == monitor.queue(changes), "Queue differs from municipal evidence")
    return snapshot, queue


def select(snapshot, queue):
    selected, deferred = {}, {}
    scope = set(snapshot["tiles"])
    for batch in queue["batches"]:
        for item in batch:
            tile = item["id"]
            require(tile in scope, "Change outside monitored coverage")
            keys = set(item["direct"] + item["context"])
            if keys & REBUILD:
                selected[tile] = sorted(keys & REBUILD)
            if keys - REBUILD:
                deferred[tile] = sorted(keys - REBUILD)
    return selected, deferred


def packages(world, snapshot, selected):
    scope = set(snapshot["tiles"])
    owners, targets = {}, {}
    pending = set()
    for key, missing in snapshot["pending"].items():
        if key in REBUILD:
            for fid in missing:
                row = snapshot["layers"][key][fid]
                pending.update(row["direct"] + row["context"])
    for region in world["regions"]:
        tiles = set(region["tileIds"])
        require(tiles.isdisjoint(owners), "Overlapping source packages")
        owners.update(dict.fromkeys(tiles, region["id"]))
        if tiles.intersection(selected):
            require(tiles <= scope, "Incomplete package monitoring")
            require(tiles.isdisjoint(pending), "Package contains unconfirmed removals")
            targets[region["id"]] = sorted(tiles)
    require(scope <= owners.keys(), "Monitor and certified world coverage differ")
    return targets


def compare_tile(before, after):
    require(all(before[k] == after[k] for k in ("id", "index", "bounds", "origin")), "Sector moved")
    old, new = before["coverage"], after["coverage"]
    failures = []
    if new["terrainTotal"] != old["terrainTotal"] or new["terrainKnown"] < old["terrainKnown"]:
        failures.append("terrain-coverage-loss")
    for key in ("buildings", "props"):
        if old[key] and not new[key]:
            failures.append(key+"-disappeared")
    for key in ("road", "sidewalk"):
        a, b = old["surfaces"][key], new["surfaces"][key]
        if a["triangles"] and not b["triangles"]:
            failures.append(key+"-disappeared")
        if b["droppedTrianglesMissingTerrain"] > a["droppedTrianglesMissingTerrain"]:
            failures.append(key+"-missing-terrain")
    old_ids, new_ids = set(before["buildingIds"]), set(after["buildingIds"])
    return dict(id=before["id"], before=old, after=new, failures=failures,
                addedBuildings=sorted(new_ids-old_ids), removedBuildings=sorted(old_ids-new_ids),
                changedAssets=sorted(k for k in before["assets"] if before["assets"][k] != after["assets"][k]))


def compare_package(root, region):
    report = read(root/region["reports"]["urban"]["path"])
    fit = dict(report["buildingQuality"])
    review = fit.pop("reviewRequired")
    return dict(revision=region["revision"], buildings=report["reconstructedBuildings"],
                rejected=len(report["rejectedModels"]), fit=fit, reviewCount=len(review))


def object_delta(root, before, candidate, after):
    def inventory(folder, tile, layer, field):
        manifest = read(folder/tile["metadata"][layer]["path"])
        return {item["id"]: item for item in manifest[field]}

    a = inventory(root, before, "urban", "ownedBuildings")
    b = inventory(candidate, after, "urban", "ownedBuildings")
    shared = set(before["buildingIds"]) & set(after["buildingIds"])
    heights = [abs(a[key]["heightM"]-b[key]["heightM"]) for key in shared]
    old = inventory(root, before, "props", "instances")
    new = inventory(candidate, after, "props", "instances")
    return dict(sharedBuildings=len(shared), maxHeightDifferenceM=max(heights, default=None),
                addedProps=dict(Counter(new[k]["kind"] for k in new.keys()-old.keys())),
                removedProps=dict(Counter(old[k]["kind"] for k in old.keys()-new.keys())),
                movedProps=sum(old[k]["positionXY"] != new[k]["positionXY"] for k in old.keys() & new.keys()))


def compare(root, world, candidate, updated, targets, selected=None):
    original = {r["id"]: r for r in world["regions"]}
    current = {r["id"]: r for r in updated["regions"]}
    require(original.keys() == current.keys(), "Package inventory changed")
    reports, failures = {}, []
    for name, region in original.items():
        new = current[name]
        require(set(region["tileIds"]) == set(new["tileIds"]), "Package boundaries changed")
        if name not in targets:
            require(region["revision"] == new["revision"], "Unselected package changed")
            continue
        a, b = compare_package(root, region), compare_package(candidate, new)
        reports[name] = dict(before=a, after=b)
        if b["rejected"] > a["rejected"]:
            failures.append([name, "additional-rejected-buildings"])
    before = {t["id"]: t for t in world["tiles"]}
    after = {t["id"]: t for t in updated["tiles"]}
    require(before.keys() == after.keys(), "Sector inventory changed")
    rows = []
    for tiles in targets.values():
        frozen = prop_only(tiles, selected or {})
        for tile in tiles:
            row = compare_tile(before[tile], after[tile])
            if frozen and set(row["changedAssets"]) - {"props"}:
                row["failures"].append("non-prop-asset-changed")
            row.update(object_delta(root, before[tile], candidate, after[tile]))
            rows.append(row)
    failures.extend([row["id"], reason] for row in rows for reason in row["failures"])
    return dict(packages=reports, sectors=rows, failures=failures, passed=not failures)


def prop_only(tiles, selected):
    keys = {key for t in tiles for key in selected.get(t, [])}
    return bool(keys) and keys <= PROP_LAYERS.keys()


def assemble(root, world, snapshot, targets, selected, work, roofer, out):
    catalog = lidar.fetch_catalog(lambda start: sources.checked(sources.retry(lidar.fetch_page, start)))
    parts, checksums = [], {}
    for region in world["regions"]:
        name = region["id"]
        # Scratch paths never use names supplied by the source catalog.
        target = work/str(len(parts))
        if name in targets:
            reuse = root if prop_only(targets[name], selected) else None
            checksums[name] = inputs.rebuild(snapshot, region, catalog, work/"lidar", target, roofer, reuse=reuse)
        else:
            # Give compose a read-only view of the original content-addressed package.
            target.mkdir()
            (target/"world.json").symlink_to(root/region["sourceCatalog"]["path"])
            for folder in ("assets", "metadata"):
                (target/folder).symlink_to(root/folder, target_is_directory=True)
        parts.append((name, target))
    candidate = work/"world"
    updated = compose(parts, candidate, out/"seams.json")
    archive.verify_world(candidate, updated["revision"])
    delta = compare(root, world, candidate, updated, targets, selected)
    delta.update(revision=updated["revision"], sourceHashes=checksums)
    (out/"comparison.json").write_bytes(encoded(delta))
    require(delta["passed"], "Geometry regression, inspect comparison.json")
    return archive.pack(candidate, out/"candidate.zip", updated["revision"])


def run(folder, out, root=None, revision=None, roofer="roofer", limit=12, inspect_only=False):
    snapshot, queue = load_monitor(folder)
    selected, deferred = select(snapshot, queue)
    result = dict(kind="regional-package-refresh", schemaVersion=1, reviewOnly=True,
                  snapshot=snapshot["revision"], changes=queue["changes"], baseline=revision,
                  selected=selected, deferred=deferred, state="no-rebuild")
    out.mkdir(parents=True, exist_ok=False)
    try:
        if not selected:
            return result
        if inspect_only:
            result["state"] = "needs-world"
            return result
        require(root and revision, "Supply a certified world and its revision")
        root = root.resolve()
        archive.verify_world(root, revision)
        world = read(root/"world.json")
        targets = packages(world, snapshot, selected)
        count = sum(map(len, targets.values()))
        result.update(targets=targets, sectors=count,
                      propsOnly=sorted(k for k, v in targets.items() if prop_only(v, selected)),
                      reusedPackages=len(world["regions"])-len(targets))
        require(0 < count <= limit, "Refresh exceeds the sector budget, review the plan before retrying")
        with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
            result["candidate"] = assemble(root, world, snapshot, targets, selected, Path(tmp), roofer, out)
        result["state"] = "candidate"
        return result
    except Exception as exc:
        result.update(state="failed", error=type(exc).__name__)
        raise
    finally:
        (out/"refresh.json").write_bytes(encoded(result))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--monitor", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--world", type=Path)
    parser.add_argument("--revision")
    parser.add_argument("--roofer", default="roofer")
    parser.add_argument("--limit", type=int, default=12)
    parser.add_argument("--inspect", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    result = run(args.monitor, args.out, args.world, args.revision, args.roofer, args.limit, args.inspect)
    logging.info("%s, %d affected sectors, %d with deferred layers", result["state"],
                 len(result["selected"]), len(result["deferred"]))


if __name__ == "__main__":
    main()
