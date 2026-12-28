"""Plan an exact, edge-connected expansion from a verified world and municipal surveys."""
import argparse
import json
import math
from pathlib import Path
import tempfile

import lidar_catalog as lc
import regional_archive
import regional_distributed as distributed
import regional_orchestrator as orch
import regional_survey
import world_grid as grid
from regional_world import encoded, read, require


def candidates(surveys, catalog, baseline):
    """Keep only measured urban cells; feature counts alone do not imply coverage."""
    rows = {}
    for survey in surveys:
        require(survey["kind"] == "regional-urban-survey" and survey["grid"] == grid.GRID
                and survey["candidateTiles"] == len(survey["tiles"]), "Incompatible survey")
        for row in survey["tiles"]:
            cell = tuple(row["index"])
            require(len(cell) == 2 and all(type(i) is int for i in cell)
                    and row["id"] == grid.tile_id(*cell) and row["bounds"] == grid.tile_bounds(*cell),
                    "Invalid survey frame")
            require(cell not in rows or rows[cell] == row, "Conflicting survey evidence")
            rows[cell] = row
    require(rows, "Empty survey")
    valid = {}
    for tile in lc.source_plan(catalog, indices=rows)["tiles"]:
        cell = tuple(tile["index"])
        row = rows[cell]
        if cell in baseline or row["sourceStatus"] != "sources-planned":
            continue
        require(tile["status"] == row["sourceStatus"] and row["sourceSheets"] == tile["sourceSheets"],
                f"Stale LiDAR inventory for {row['id']}")
        e = row["evidence"]
        values = (e["parcels"]["areaM2"], e["streets"]["lengthM"], e["sidewalks"]["areaM2"])
        counts = {k: e[k]["features"] for k in regional_survey.LAYERS}
        require(all(type(v) in (int, float) and math.isfinite(v) and v >= 0 for v in values)
                and all(type(n) is int and n >= 0 for n in counts.values()), "Invalid survey metrics")
        if min(values) > 0 and min(counts[k] for k in ("parcels", "streets", "sidewalks")) > 0:
            valid[cell] = row
    return valid


def neighbors(cell):
    x, y = cell
    return ((x-1, y), (x+1, y), (x, y-1), (x, y+1))


def choose(rows, baseline, count, *, max_block=8, preferred=None, urban=None):
    """Prefer compact blocks up to eight cores. Backtrack to avoid stranded singletons."""
    require(2 <= count <= min(256, len(rows)), "Need 2–256 eligible new cells within the survey")
    preferred = preferred or {}
    blocks = []
    for x, y in sorted(rows):
        for w in range(1, 5):
            for h in range(1, 5):
                if not 2 <= w*h <= min(8, max_block, count):
                    continue
                block = frozenset(orch.rectangle(x, y, w, h))
                if block <= rows.keys():
                    border = [n for c in block for n in neighbors(c) if n not in block]
                    sheets = {s for c in block for s in rows[c]["sourceSheets"]}
                    share = sum(urban[c] > 0 for c in block)/len(block) if urban is not None else 0
                    area = round(math.fsum(urban[c] for c in block)) if urban is not None else 0
                    blocks.append((block, border, sheets, share, area))
    attempted = set()

    def search(added, used, candidates):
        remaining = count - len(added)
        if not remaining:
            return []
        if added in attempted:
            return None
        if len(attempted) >= 1000:
            return None
        attempted.add(added)
        covered = baseline | added
        options = []
        for block, border, sheets, share, area in candidates:
            if len(block) > remaining or remaining-len(block) == 1 or block & added:
                continue
            contact = sum(n in covered for n in border)
            if contact:
                links = sum(preferred.get(c, 0) for c in block)
                score = (-share, -len(block), -area, -links, len(border)-2*contact, len(sheets-used), sorted(block))
                options.append((score, block, sheets))
        for _, block, sheets in sorted(options, key=lambda option: option[0]):
            tail = search(added | block, used | sheets, candidates)
            if tail is not None:
                return [[list(i) for i in sorted(block)]] + tail
        return None

    # Exhaust the bounded urban-only search before admitting mixed rectangles.
    if urban is not None:
        primary = [option for option in blocks if option[3] == 1]
        if len(primary) < len(blocks) and len({c for block, *_ in primary for c in block}) >= count:
            result = search(frozenset(), set(), primary)
            if result is not None:
                return result
            attempted.clear()
    result = search(frozenset(), set(), blocks)
    require(result is not None or len(attempted) < 1000, "Search budget reached; narrow the window or reduce count")
    require(result is not None, "Cannot connect requested cells in buildable rectangles")
    return result


def generate(world, surveys, catalog, count, runners, epoch, *, rectangles=None, boundary=None):
    cells = {t["id"]: tuple(t["index"]) for t in world["tiles"]}
    baseline = set(cells.values())
    require(len(baseline) == len(cells) == len(world["tiles"])
            and all(grid.tile_id(*i) == sid for sid, i in cells.items()), "Invalid baseline tiles")
    included = {r["id"]: [list(cells[s]) for s in sorted(r["tileIds"])] for r in world["regions"]}
    require(len(included) == len(world["regions"]) and
            {tuple(i) for batch in included.values() for i in batch} == baseline, "Incomplete baseline")
    rows = candidates(surveys, catalog, baseline)
    fresh = choose(rows, baseline, count) if rectangles is None else rectangles
    selected = {tuple(i) for batch in fresh for i in batch}
    require(len(selected) == count and selected <= rows.keys(), "Invalid selected growth cells")
    wanted = sorted(baseline | selected)
    xs, ys = zip(*wanted)
    target = f"growth-{len(wanted)}"
    item = {"minIndex": [min(xs), min(ys)], "maxIndexExclusive": [max(xs)+1, max(ys)+1],
            "indices": [list(i) for i in wanted], "includeRegions": [], "includeBatches": included,
            "maxBatchSide": 4, "freshBatches": fresh, "requireFrozenSeed": True,
            "frozenSeed": {"combinedRevision": world["revision"],
                           "regions": {r["id"]: r["revision"] for r in world["regions"]}}}
    if boundary is not None:
        item["boundaryRecords"] = boundary
    spec = {"schemaVersion": 1, "gridCrs": grid.GRID["crs"], "targets": {target: item}}
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "target.json"
        path.write_bytes(encoded(spec))
        plan = orch.make_plan(catalog, target, epoch, spec=path)
    evidence = [rows[c] for c in sorted(selected)]
    workload = {"kind": "regional-workload-survey", "schemaVersion": 1,
                "sourceSha256": orch.fingerprint(evidence),
                "cells": {r["id"]: {k: r["evidence"][k]["features"] for k in regional_survey.LAYERS}
                          for r in evidence}}
    layout = distributed.schedule(plan, runners, distributed.workload_from_survey(plan, workload), shared=True)
    return {"target": spec, "plan": plan, "schedule": layout, "workload": workload,
            "selection": {"baseline": world["revision"], "eligible": len(rows), "selected": evidence,
                          "surveyHashes": sorted(orch.fingerprint(s) for s in surveys)}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--world", type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--catalog", type=Path, default=lc.DEFAULT_CATALOG)
    parser.add_argument("--survey", type=Path, action="append", default=[])
    parser.add_argument("--indices", nargs=4, type=int, action="append", default=[])
    parser.add_argument("--count", type=int, required=True)
    parser.add_argument("--runners", type=int, default=8)
    parser.add_argument("--epoch", default="lidar2024-wfs-pilot-v1")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    require(args.survey or args.indices, "Supply saved surveys or grid windows")
    regional_archive.verify_world(args.world, args.revision)
    catalog = lc.read_catalog(args.catalog)
    surveys = [read(p) for p in args.survey]
    surveys.extend(regional_survey.survey(catalog, window) for window in args.indices)
    result = generate(read(args.world / "world.json"), surveys, catalog, args.count, args.runners, args.epoch)
    args.out.mkdir(parents=True, exist_ok=False)
    for name, data in result.items():
        (args.out / f"{name}.json").write_bytes(encoded(data))
    print(json.dumps({k: result["plan"][k] for k in ("target", "targetTiles", "newTiles", "revision")}))


if __name__ == "__main__":
    main()
