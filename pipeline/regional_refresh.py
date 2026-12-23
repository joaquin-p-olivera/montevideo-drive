"""Build isolated replacement packages from a municipal monitor artifact."""
import argparse
from collections import Counter
import logging
import shutil
from pathlib import Path
import tempfile

import lidar_catalog as lidar
import regional_archive as archive
from regional_compose import compose
import regional_municipal as monitor
import regional_municipal_sources as sources
from regional_pbr_context import verify
import regional_refresh_sources as inputs
import regional_refresh_queue as backlog
from regional_world import encoded, read, require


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

    def placed_xy(item):
        # Historical positionXY is the source point even after a sidewalk snap.
        return item["worldPosition"][:2] if "worldPosition" in item else item["positionXY"]

    a = inventory(root, before, "urban", "ownedBuildings")
    b = inventory(candidate, after, "urban", "ownedBuildings")
    shared = set(before["buildingIds"]) & set(after["buildingIds"])
    heights = [abs(a[key]["heightM"]-b[key]["heightM"]) for key in shared]
    old = inventory(root, before, "props", "instances")
    new = inventory(candidate, after, "props", "instances")
    return dict(sharedBuildings=len(shared), maxHeightDifferenceM=max(heights, default=None),
                addedProps=dict(Counter(new[k]["kind"] for k in new.keys()-old.keys())),
                removedProps=dict(Counter(old[k]["kind"] for k in old.keys()-new.keys())),
                movedProps=sum(placed_xy(old[k]) != placed_xy(new[k]) for k in old.keys() & new.keys()))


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
        frozen = backlog.prop_only(tiles, selected or {})
        for tile in tiles:
            row = compare_tile(before[tile], after[tile])
            if frozen and set(row["changedAssets"]) - {"props"}:
                row["failures"].append("non-prop-asset-changed")
            row.update(object_delta(root, before[tile], candidate, after[tile]))
            rows.append(row)
    failures.extend([row["id"], reason] for row in rows for reason in row["failures"])
    return dict(packages=reports, sectors=rows, failures=failures, passed=not failures)


def validate(root, world, parts, work, targets, selected, checksums, report):
    report.mkdir()
    candidate = work/"world"
    updated = compose(parts, candidate, report/"seams.json")
    archive.verify_world(candidate, updated["revision"])
    delta = compare(root, world, candidate, updated, targets, selected)
    delta.update(revision=updated["revision"], sourceHashes=checksums)
    (report/"comparison.json").write_bytes(encoded(delta))
    require(delta["passed"], "Geometry regression, inspect comparison.json")
    summaries = {row["id"]: dict(assets=row["changedAssets"], addedBuildings=len(row["addedBuildings"]),
                                  removedBuildings=len(row["removedBuildings"]), addedProps=row["addedProps"],
                                  removedProps=row["removedProps"], movedProps=row["movedProps"])
                 for row in delta["sectors"]}
    return updated["revision"], summaries


def assemble(root, world, snapshot, targets, selected, work, roofer, out, jobs):
    """Build independently and keep only combinations that pass the whole-world audit."""
    frozen, built, hashes = {}, {}, {}
    regions = {r["id"]: r for r in world["regions"]}
    for i, (name, region) in enumerate(regions.items()):
        target = work/str(i)
        target.mkdir()
        (target/"world.json").symlink_to(root/region["sourceCatalog"]["path"])
        for folder in ("assets", "metadata"):
            (target/folder).symlink_to(root/folder, target_is_directory=True)
        frozen[name] = target

    def failed(name, phase, error):
        logging.warning("Holding %s at %s (%s)", name, phase, type(error).__name__)
        jobs[name].update(status="failed", phase=phase, error=type(error).__name__)

    catalog = None
    for i, (name, tiles) in enumerate(targets.items()):
        try:
            if catalog is None:
                catalog = lidar.fetch_catalog(lambda start: sources.checked(sources.retry(lidar.fetch_page, start)))
            dest = work/f"rebuilt-{i}"
            reuse = root if backlog.prop_only(tiles, selected) else None
            hashes[name] = inputs.rebuild(snapshot, regions[name], catalog, work/"lidar", dest, roofer, reuse=reuse)
            built[name] = dest
        except Exception as exc:
            failed(name, "rebuild", exc)
    if not built:
        return None

    def check(names, label):
        parts = [(name, built[name] if name in names else folder) for name, folder in frozen.items()]
        with tempfile.TemporaryDirectory(dir=work) as tmp:
            stage = Path(tmp)
            result = validate(root, world, parts, stage, {k: targets[k] for k in names}, selected,
                              {k: hashes[k] for k in names}, out/label)
            # Keep the last good combination until its replacement passes every check.
            if (work/"accepted").exists():
                shutil.rmtree(work/"accepted")
            (stage/"world").rename(work/"accepted")
        return result

    # Try joint changes first, since a seam can require new geometry on both sides.
    accepted = list(built)
    label = "combined"
    try:
        revision, changes = check(accepted, label)
    except Exception as error:
        if len(built) == 1:
            failed(accepted[0], "validation", error)
            return None
        accepted = []
        for i, name in enumerate(built):
            try:
                revision, changes = check(accepted+[name], f"trial-{i}")
                label = f"trial-{i}"
                accepted.append(name)
            except Exception as exc:
                failed(name, "validation", exc)
        if not accepted:
            return None
    for name in accepted:
        jobs[name].update(status="validated", report=label,
                          updates={t: changes[t] for t in targets[name]})
    return archive.pack(work/"accepted", out/"candidate.zip", revision)


def run(folder, out, root=None, revision=None, roofer="roofer", limit=12, inspect_only=False,
        previous=None, scan=0):
    snapshot, queue = load_monitor(folder)
    state = backlog.accumulate(folder, snapshot, queue, revision, previous, scan)
    selected = backlog.selected(state)
    prior = state["candidate"]
    result = dict(kind="regional-package-refresh", schemaVersion=1, reviewOnly=True, cycle=state["cycle"],
                  scan=scan, source=state["source"], snapshot=snapshot["revision"], changes=queue["changes"],
                  baseline=revision, inputRevision=prior["revision"] if prior else revision,
                  selected=selected, deferred=state["deferred"], state="no-rebuild", jobs={})
    out.mkdir(parents=True, exist_ok=False)
    try:
        if inspect_only:
            if selected:
                result["state"] = "needs-candidate" if prior else "needs-world"
            return result
        candidate = None
        if selected:
            require(revision and (root or prior), "Supply a certified world and its revision")
            with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
                work = Path(tmp).resolve()
                if prior:
                    root = work/"previous"
                    archive.restore(previous/"candidate.zip", root, prior["revision"])
                else:
                    root = root.resolve()
                    archive.verify_world(root, revision)
                world = read(root/"world.json")
                targets, jobs = backlog.schedule(world, snapshot, state, limit)
                result.update(targets=targets, jobs=jobs, sectors=sum(map(len, targets.values())),
                              propsOnly=sorted(k for k, v in targets.items() if backlog.prop_only(v, selected)))
                if targets:
                    candidate = assemble(root, world, snapshot, targets, selected, work, roofer, out, jobs)
                result["reusedPackages"] = len(world["regions"])-sum(
                    j["status"] == "validated" for j in jobs.values())
        backlog.finish(state, result["jobs"], candidate)
        result.update(remaining=backlog.selected(state), candidate=state["candidate"])
        if state["pending"]:
            result["state"] = "partial" if candidate else "pending"
        elif candidate:
            result["state"] = "candidate"
        backlog.save(out, state, snapshot, previous)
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
    parser.add_argument("--previous", type=Path, help="Last complete refresh checkpoint directory")
    parser.add_argument("--scan", type=int, default=0, help="Monotonic monitor run ID for ordered replay")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    result = run(args.monitor, args.out, args.world, args.revision, args.roofer, args.limit, args.inspect,
                 args.previous, args.scan)
    logging.info("%s, %d affected sectors, %d with deferred layers", result["state"],
                 len(result["selected"]), len(result["deferred"]))


if __name__ == "__main__":
    main()
