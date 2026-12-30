"""Recover failed rectangles using the certified world's read-only geometry."""
from collections import defaultdict
import logging

from regional_campaign import atomic, seal
from regional_campaign_plan import members, prospects
from regional_campaign_repair import assess, replace
from regional_orchestrator import fingerprint, validate_plan
from regional_repair import partition
from regional_world import digest, encoded, read, require
from world_grid import tile_id


def shared_group(group, pairs):
    """Keep the exact coverage and put each disputed fresh pair in one rectangle."""
    require(0 < sum(map(len, group)) <= 12, "Oversize geometry repair")
    if not pairs:
        return group
    blocks = [frozenset(map(tuple, block)) for block in group]
    cells = set().union(*blocks)
    coordinates = {tile_id(*c): c for c in cells}
    constraints = {(coordinates[a], coordinates[b]) for a, b in pairs}
    # A campaign group has at most twelve cells (at most 4096 subsets).
    cover = partition(cells, blocks, constraints, lambda: None)
    if not cover or any(len(block) > 8 for block in cover):
        return None
    return [[list(cell) for cell in sorted(block)] for block in cover]


def context(group, audit):
    """Use exact frozen observations, never edit the certified side of a seam."""
    pending = set(members(group))
    pairs, pins, obstacles = set(), {}, defaultdict(dict)
    for row in audit["edges"] + audit["corners"]:
        if not row["passed"]:
            if not set(row["tiles"]) <= pending:
                return None
            pairs.add(tuple(row["tiles"]))
    for error in audit["ownership"]["errors"]:
        if error["type"] == "cross-batch-reference-disagreement":
            tile = error["tile"]
            for _, owner in error["missing"] + error["unexpected"]:
                if tile in pending and owner in pending:
                    pairs.add((tile, owner))
                elif owner not in pending or not error["unexpected"]:
                    return None
            if tile not in pending:
                for bid, owner in error["unexpected"]:
                    pins[bid] = [tile, owner]
        else:
            a, b = error["ownerTiles"]
            if a in pending and b in pending:
                pairs.add((a, b))
            elif error["type"] == "cross-batch-prop-building" and a in pending:
                obstacles[a][error["ids"][1]] = b
            else:
                return None
    revised = shared_group(group, pairs)
    if not revised or (not pins and not obstacles and revised == group):
        return None
    return dict(group=revised, pins=pins, obstacles=dict(obstacles))


def inject(build, root, world, shared):
    """Fingerprint only the fresh packages receiving verified neighbor evidence."""
    from shapely.geometry import shape
    from regional_seams import canonical_footprint

    require(shared["world"] == world["revision"] == build["seedCombinedRevision"],
            "Stale shared geometry")
    regions = {sid: region for region in world["regions"] for sid in region["tileIds"]}
    cache = {}

    def feature(tile, bid, owner):
        entry = regions[tile]["footprints"]
        key = entry["sha256"]
        if key not in cache:
            path = root/entry["path"]
            require(digest(path.read_bytes()) == key, "Corrupt neighbor evidence")
            cache[key] = {f["id"]: f for f in read(path)["features"]}
        row = cache[key].get(bid)
        require(row and row["properties"]["owner"] == owner and row["properties"]["id"] == bid,
                "Missing verified neighbor footprint")
        canonical_footprint(shape(row["geometry"]), bid)
        return row

    attached = set()
    for batch in build["batches"]:
        params = batch["params"]
        if "seedRevision" in params:
            continue
        fresh = {tile_id(*i) for i in batch["indices"]}
        pins = {bid: feature(tile, bid, owner) for bid, (tile, owner) in shared["pins"].items()
                if owner in fresh}
        obstacles = {bid: feature(owner, bid, owner)["geometry"] for tile in sorted(fresh)
                     for bid, owner in shared["obstacles"].get(tile, {}).items()}
        attached.update(pins)
        attached.update(obstacles)
        if pins:
            params["boundaryRecords"] = pins
        if obstacles:
            params["neighborBuildings"] = obstacles
        batch["fingerprint"] = fingerprint(params)
    require(attached == set(shared["pins"]).union(*shared["obstacles"].values()),
            "Shared evidence does not match fresh owners")
    return validate_plan(seal({k: v for k, v in build.items() if k != "revision"}))


def strategy(plan, number, revision):
    group = plan["groups"][number]
    shared = plan.get("sharedContext")
    if shared and shared["world"] == revision:
        return shared["strategy"]
    return fingerprint([revision, group])


def recover(folder, prior, history, certificate, world, index, data, districts, catalog, surveys,
            *, legacy=False, pool=None):
    number = len(history)
    revision = world["revision"]
    rejected, audit_id, build_id = assess(folder, prior, number, revision, world)
    shared = prior.get("sharedContext", {})
    if not legacy and shared.get("world") != revision and read(folder/"result.json").get("compositionError"):
        audit = read(folder/"cross-batch-audit.json")
        proposal = context(prior["groups"][number], audit)
        if proposal:
            key = fingerprint([revision, proposal])
            event = dict(previousPlan=prior["revision"], certificate=certificate, failedBuild=build_id,
                         auditDigest=audit_id, deferred=[], displaced=[], replacements=[],
                         sharedStrategy=key, conflicts=audit["ownership"]["errors"])
            groups = list(prior["groups"])
            groups[number] = proposal["group"]
            body = {k: v for k, v in prior.items() if k != "revision"}
            return seal(dict(body, groups=groups, repairs=prior.get("repairs", [])+[event],
                             sharedContext=dict(proposal, world=revision, strategy=key)))
    return replace(prior, history, certificate, index, data, districts, catalog, surveys,
                   rejected, audit_id, build_id, pool=pool)


def replay(source, destination, label, plan, history, certificate, world, index, data, districts, catalog):
    """Replay the proof chain from a restored plan. Never import packages from failed runs."""
    number = len(history)
    directory = source/"diagnostics"
    attempts = sorted(directory.glob(f"{label}-retry-*"), key=lambda p: int(p.name.split("-")[-1]))
    marker = directory/"geometry.json"
    retry_current = False
    if marker.exists():
        state = read(marker)
        require(state["certificate"] == certificate and state["batch"] == label, "Wrong geometry checkpoint")
        retry_current = state.get("retryCurrent", False)
    require(not retry_current or attempts, "Missing prior geometry attempts")
    require([p.name for p in attempts] == [f"{label}-retry-{i+1}" for i in range(len(attempts))],
            "Missing geometry attempt")
    seen = set()
    pool = None
    for i, folder in enumerate(attempts + ([] if retry_current else [directory/label]), 1):
        terminal = i > len(attempts)
        require(read(source/"plan.json" if terminal else folder/"original.json") == plan,
                "Failure history diverges from the certified plan")
        key = strategy(plan, number, world["revision"])
        require(key not in seen, "Duplicate failed geometry strategy")
        seen.add(key)
        saved = None if terminal else read(folder/"replacement.json")
        legacy = saved is not None and "sharedStrategy" not in saved["repairs"][-1]
        if legacy and pool is None:
            # The frozen world, frontier and pinned surveys are identical for every replay.
            pool = prospects(plan["request"], index, data, districts, catalog, None, pinned=plan["surveys"])
        revised = recover(folder, plan, history, certificate, world, index, data, districts, catalog, None,
                          legacy=legacy, pool=pool)
        require(terminal or revised == saved, "Failed campaign replacement drift")
        target = destination/f"{label}-retry-{i}"
        for name in ("build.json", "result.json", "cross-batch-audit.json"):
            if (folder/name).is_file():
                atomic(target/name, read(folder/name))
        atomic(target/"original.json", plan)
        atomic(target/"replacement.json", revised)
        plan = revised
    if retry_current:
        require(read(source/"plan.json") == plan, "Unexpected pending strategy")
    logging.info("Recovered %d failed strategies for %s from %s", len(seen), label, certificate)
    return plan, seen
