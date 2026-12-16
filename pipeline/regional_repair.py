"""Build a reviewable retry plan from a failed distributed expansion."""
import argparse
from collections import defaultdict
import logging
from pathlib import Path
import tempfile

import lidar_catalog as lc
import regional_archive
from regional_compose import compose, SeamConflict
import regional_distributed as distributed
import regional_growth as growth
import regional_orchestrator as orch
from regional_world import encoded, read, require
from world_grid import tile_id


def failed_placements(report, expected):
    check = report["validation"]
    rows = report["sectors"]
    require(report["kind"] == "regional-props-validation" and report["passed"] is False
            and check["passed"] is False and not check["failures"] and check["duplicateIds"] == 0
            and len(rows) == len(expected) and {r["id"] for r in rows} == expected,
            "Unsupported placement failure")
    rejected = {r["id"] for r in rows if r["instances"] == 0 and r["sourceCandidatesInCore"] > 0}
    require(rejected, "No failed placements")
    return rejected


def inspect_attempt(plan, world, artifacts, temp):
    """Validate every successful worker independently, even with a partial failure."""
    seed = temp/"seed"
    frozen = orch.seed(plan, seed, world)
    packages = [(b["id"], orch.package_path(seed, b)) for b in plan["batches"] if b["id"] in frozen]
    pending = {b["id"]: b for b in plan["batches"] if b["id"] not in frozen}
    rejected, sources = set(), {}
    for root in sorted(artifacts.glob("regional-worker-shard-*")):
        result = read(root/"result.json")
        require(result["kind"] == "regional-worker-result" and result["schemaVersion"] == 1
                and root.name == "regional-worker-"+result["shard"]
                and result["planRevision"] == plan["revision"] and not result["sourceErrors"],
                "Stale worker or failed sources")
        for row in result["batches"]:
            name = row["id"]
            batch = pending.pop(name, None)
            require(batch and row["fingerprint"] == batch["fingerprint"], "Unexpected worker batch")
            if row["state"] == "failed" and row.get("currentStage") == "props":
                folder = artifacts/("regional-diagnostics-"+result["shard"])/"distributed-state/work"
                report = read(folder/name/batch["fingerprint"]/"props/report.json")
                rejected.update(failed_placements(report, {tile_id(*c) for c in batch["indices"]}))
                continue
            require(row["state"] in ("built", "reused"), "Unrelated worker failure")
            path = root/"packages"/name/batch["fingerprint"]
            catalog, hashes = distributed.package_info(path, batch)
            require(row["quality"] == orch.summary(path, catalog) and row["sourceHashes"] == hashes,
                    "Invalid worker receipt")
            for key, value in hashes.items():
                require(sources.setdefault(key, value) == value, "Inconsistent LAZ source")
            packages.append((name, path))
    require(not pending, "Missing worker packages")
    audit = temp/"audit.json"
    try:
        compose(packages, temp/"partial", audit)
    except SeamConflict:
        if not audit.exists():
            raise
    return read(audit) if audit.exists() else None, rejected


def constraints(audit, rejected, frozen, groups):
    cells = {tile_id(*c): c for c in frozen.union(*groups)}
    require(rejected <= cells.keys(), "Unknown rejected tile")
    removed = {cells[s] for s in rejected}
    require(not removed & frozen, "Frozen placement failure")
    pairs = set()
    if audit:
        require(audit["kind"] == "cross-batch-validation"
                and all(r["passed"] for r in audit["edges"]+audit["corners"]),
                "Unsupported surface conflict")
        for error in audit["ownership"]["errors"]:
            require(error["type"] == "cross-batch-reference-disagreement", "Unsupported ownership conflict")
            refs = error["missing"] + error["unexpected"]
            require(refs and error["tile"] in cells, "Invalid conflict tile")
            a = cells[error["tile"]]
            for _, owner in refs:
                require(owner in cells, "Unknown conflict owner")
                b = cells[owner]
                require(a != b and not any({a, b} <= group for group in groups),
                        "Conflict within one package")
                require(not {a, b} <= frozen, "Frozen ownership conflict")
                if a in frozen or b in frozen:
                    removed.update({a, b} - frozen)
                else:
                    pairs.add(tuple(sorted((a, b))))
    require(removed or pairs, "No repairable conflict")
    return removed, {p for p in pairs if removed.isdisjoint(p)}


def partition(cells, groups, pairs, spend):
    """Exact rectangle cover. A disputed owner and recipient must share context."""
    by_cell = defaultdict(list)
    for x, y in sorted(cells):
        for w in range(1, 5):
            for h in range(1, 5):
                if w*h < 2:
                    continue
                box = frozenset(orch.rectangle(x, y, w, h))
                if box <= cells and all((a in box) == (b in box) for a, b in pairs):
                    for cell in box:
                        by_cell[cell].append(box)
    failed = set()

    def solve(left):
        if not left:
            return []
        if left in failed:
            return None
        spend()
        choices = min(([b for b in by_cell[c] if b <= left] for c in sorted(left)), key=len)
        for box in sorted(choices, key=lambda b: (b not in groups, -len(b), sorted(b))):
            tail = solve(left-box)
            if tail is not None:
                return [box]+tail
        failed.add(left)
        return None

    affected = {c for pair in pairs for c in pair}
    fixed = [g for g in groups if g <= cells and g.isdisjoint(affected)]
    local = solve(frozenset(cells).difference(*fixed))
    return fixed + local if local is not None else solve(frozenset(cells))


def retry(groups, frozen, rows, removed, pairs, budget=5000):
    fresh = set().union(*groups)
    kept = fresh-removed
    # Never replace a proven failure with an unmeasured cell or a cell without
    # municipal tree or lighting evidence. New cells still need reconstruction.
    available = {c for c, r in rows.items() if c not in fresh | frozen and
                 any(r["evidence"][k]["features"] for k in ("trees", "lamps"))}
    attempted = set()

    def spend():
        nonlocal budget
        budget -= 1
        require(budget >= 0, "Repair search exhausted")

    def search(added):
        if added in attempted:
            return None
        spend()
        attempted.add(added)
        covered = frozen | kept | added
        if len(added) == len(removed):
            seen = set(frozen)
            stack = list(seen)
            while stack:
                for n in growth.neighbors(stack.pop()):
                    if n in covered and n not in seen:
                        seen.add(n)
                        stack.append(n)
            if seen == covered:
                return partition(kept | added, groups, pairs, spend)
            return None
        unused = available-added
        border = {n for c in covered for n in growth.neighbors(c) if n in unused}
        for c in sorted(border, key=lambda c: (-sum(n in covered for n in growth.neighbors(c)), c)):
            result = search(added | {c})
            if result:
                return result
        return None

    require(len(removed) <= len(available), "Insufficient replacement evidence")
    result = search(frozenset())
    require(result, "No connected repair with shared contexts")
    return sorted([[list(c) for c in sorted(box)] for box in result])


def repair(plan, world, surveys, catalog, audit, rejected, runners):
    orch.validate_plan(plan)
    frozen = {tuple(t["index"]) for t in world["tiles"]}
    seeds = {b["id"]: b["params"]["seedRevision"] for b in plan["batches"] if "seedRevision" in b["params"]}
    require(plan.get("requireFrozenSeed") and world["revision"] == plan["seedCombinedRevision"]
            and seeds == {r["id"]: r["revision"] for r in world["regions"]}, "Wrong frozen baseline")
    groups = {frozenset(map(tuple, b["indices"])) for b in plan["batches"] if b["id"] not in seeds}
    original = set().union(*groups)
    rows = growth.candidates(surveys, catalog, frozen)
    require(original <= rows.keys() and len(original) == plan["newTiles"], "Incomplete survey")
    removed, pairs = constraints(audit, rejected, frozen, groups)
    fresh = retry(groups, frozen, rows, removed, pairs)
    epochs = {b["params"]["epoch"] for b in plan["batches"] if b["id"] not in seeds}
    require(len(epochs) == 1, "Mixed source epochs")
    result = growth.generate(world, surveys, catalog, len(original), runners, epochs.pop(), rectangles=fresh)
    chosen = {tuple(c) for box in fresh for c in box}
    result["repair"] = {
        "sourcePlan": plan["revision"], "retryPlan": result["plan"]["revision"], "certified": False,
        "failedPlacements": sorted(rejected), "sharedContextPairs": sorted(pairs),
        "removed": sorted(removed), "added": sorted(chosen-original),
        "unchangedRectangles": sum(frozenset(map(tuple, b)) in groups for b in fresh),
        "audit": audit,
    }
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("world", "artifacts", "plan", "out"):
        parser.add_argument("--"+field, type=Path, required=True)
    parser.add_argument("--survey", type=Path, action="append", required=True)
    parser.add_argument("--catalog", type=Path, default=lc.DEFAULT_CATALOG)
    parser.add_argument("--runners", type=int, default=8)
    args = parser.parse_args()
    plan = orch.validate_plan(read(args.plan))
    regional_archive.verify_world(args.world, plan["seedCombinedRevision"])
    with tempfile.TemporaryDirectory() as tmp:
        audit, rejected = inspect_attempt(plan, args.world, args.artifacts, Path(tmp))
    data = repair(plan, read(args.world/"world.json"), [read(p) for p in args.survey],
                  lc.read_catalog(args.catalog), audit, rejected, args.runners)
    args.out.mkdir(parents=True, exist_ok=False)
    for key, value in data.items():
        (args.out/(key+".json")).write_bytes(encoded(value))
    logging.info("Retry %s requires a new reconstruction", data["plan"]["revision"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
