"""Recover a failed expansion without changing a certified sector or relaxing a seam check."""
from regional_campaign import seal
import regional_campaign_plan as planner
import regional_campaign_scale as scale
import regional_growth as growth
import regional_orchestrator as builder
import regional_repair as repair
from regional_world import digest, encoded, read, require
from world_grid import tile_id


def conflicted(audit, frozen, pending, *, automatic=False):
    """Only defer pending sectors directly implicated by verified conflicts."""
    require(audit["kind"] == "cross-batch-validation" and audit["schemaVersion"] == 1
            and audit["passed"] is False, "Expected a failed seam audit")
    excluded = set()

    def pair(a, b):
        if automatic and a != b and {a, b} <= pending:
            excluded.update((a, b))
            return
        require((a in frozen and b in pending) or (b in frozen and a in pending),
                "Conflict is not between a new and a frozen sector")
        excluded.add(b if a in frozen else a)

    for row in audit["edges"] + audit["corners"]:
        if not row["passed"]:
            pair(*row["tiles"])
    ownership = audit["ownership"]
    require(ownership["passed"] == (not ownership["errors"]), "Inconsistent ownership report")
    for row in ownership["errors"]:
        if automatic and row["type"] in {"cross-batch-prop-building", "cross-batch-prop-duplicate",
                                          "cross-batch-prop-overlap", "cross-owner-footprint-overlap"}:
            require(len(set(row["ids"])) == len(row["ids"]) == len(row.get("ownerTiles", [])) == 2,
                    "Incomplete owner trace")
            pair(*row["ownerTiles"])
            continue
        require(row["type"] == "cross-batch-reference-disagreement", "Unsupported ownership error")
        refs = row["missing"] + row["unexpected"]
        require(refs, "Missing disputed owner")
        for _, owner in refs:
            pair(row["tile"], owner)
    require(excluded, "No recoverable conflicts")
    return excluded


def deferred(folder, plan, receipt, world):
    number = len(receipt["history"])
    require(not receipt["complete"] and read(folder/"plan.json") == plan
            and read(folder/"latest.json")["certificate"] == receipt["revision"], "Wrong repair checkpoint")
    source = folder/"diagnostics"/f"batch-{number+1:03d}"
    return assess(source, plan, number, receipt["worldRevision"], world)


def failed_packages(spec, result, pending):
    """Defer an unbuilt fresh rectangle. Never substitute frozen packages or failed source staging."""
    batches = {b["id"]: b for b in spec["batches"]}
    require(not result.get("sourceErrors") and not result.get("blockedSingletons")
            and len(result["batches"]) == len(batches) and {r["id"] for r in result["batches"]} == batches.keys(),
            "Incomplete build failure")
    excluded = set()
    for row in result["batches"]:
        if row["state"] in {"reused", "built"}:
            continue
        batch = batches[row["id"]]
        cells = {tile_id(*c) for c in batch["indices"]}
        require(row["state"] == "failed" and row.get("currentStage") in {"urban", "props", "world"}
                and row.get("fingerprint") == batch["fingerprint"] and not batch["params"].get("seedRevision")
                and cells <= pending, "Unexpected package failure")
        excluded.update(cells)
    require(excluded, "No fresh package failed")
    return excluded


def assess(source, plan, number, revision, world):
    spec = builder.validate_plan(read(source/"build.json"))
    result = read(source/"result.json")
    frozen = {t["id"] for t in world["tiles"]}
    pending = set(planner.members(plan["groups"][number]))
    require(spec["seedCombinedRevision"] == revision == world["revision"]
            and spec["requireFrozenSeed"] and spec["newTiles"] == len(pending)
            and {tile_id(*c) for c in spec["targetIndices"]} == frozen | pending
            and result["planRevision"] == spec["revision"] and result["passed"] is False,
            "Failure does not match the next expansion")
    automatic = bool(plan["request"].get("targetTotal"))
    if automatic and not result.get("compositionError"):
        return failed_packages(spec, result, pending), digest(encoded(result)), spec["revision"]
    require(not result.get("sourceErrors") and not result.get("blockedSingletons"),
            "Source failures cannot be used as geometry evidence")
    require(result.get("compositionError", "").startswith("Cross-batch seam/ownership conflict"),
            "Not a seam failure")
    audit = read(source/"cross-batch-audit.json")
    return conflicted(audit, frozen, pending, automatic=automatic), digest(encoded(audit)), spec["revision"]


def regroup(groups, rows, frozen, excluded, limit):
    """Retain unaffected rectangles and emit a connected build order."""
    boxes = {frozenset(map(tuple, block)) for group in groups for block in group}
    previous = set().union(*boxes)
    removed = {cell for cell in previous if tile_id(*cell) in excluded}
    kept = previous - removed
    require(removed and kept <= rows.keys(), "Missing evidence for retained sectors")
    candidates = {c: r for c, r in rows.items() if r["id"] not in excluded}
    # Fill gaps inside the planned footprint before widening the expansion.
    interior = {c: r for c, r in candidates.items() if c in previous or
                sum(n in kept for n in growth.neighbors(c)) >= 2}
    if len(interior.keys() - previous) >= len(removed):
        try:
            blocks = repair.retry(boxes, frozen, interior, removed, set())
        except ValueError:
            blocks = repair.retry(boxes, frozen, candidates, removed, set())
    else:
        blocks = repair.retry(boxes, frozen, candidates, removed, set())
    chosen = {tuple(c) for block in blocks for c in block}
    require(len(chosen) == len(previous) and kept <= chosen <= candidates.keys(),
            "Unexpected change in coverage")
    if any(len(block) > min(8, limit) for block in blocks):
        return planner.batches({c: rows[c] for c in chosen}, frozen, len(chosen), limit)
    order = {tuple(c): i for i, group in enumerate(groups) for block in group for c in block}
    blocks.sort(key=lambda block: min(order.get(tuple(c), len(groups)) for c in block))
    queue, covered = [], set(frozen)
    while blocks:
        block = next((b for b in blocks if any(n in covered for c in b for n in growth.neighbors(c))), None)
        require(block, "Disconnected repair")
        blocks.remove(block)
        if not queue or sum(map(len, queue[-1])) + len(block) > limit:
            queue.append([])
        queue[-1].append(block)
        covered.update(map(tuple, block))
    return queue


def replan(folder, prior, receipt, world, index, data, districts, catalog, saved):
    rejected, audit, build = deferred(folder, prior, receipt, world)
    return replace(prior, receipt["history"], receipt["revision"], index, data, districts, catalog, saved,
                   rejected, audit, build)


def replace(prior, certified, certificate, index, data, districts, catalog, saved, rejected, audit, build, *, pool=None):
    history = prior.get("repairs", [])
    excluded = rejected | {sid for event in history for sid in event["deferred"]}
    request = prior["request"]
    pinned = prior.get("surveys")
    if pinned is not None:
        require([digest(encoded(s)) for s in pinned] == prior["surveyDigests"], "Damaged frontier survey")
    territory, surveys, frozen, rows = pool or planner.prospects(
        request, index, data, districts, catalog, saved, pinned=pinned)
    urban = scale.urban_areas(request, territory)
    start = len(certified)
    prefix = prior["groups"][:start]
    if request.get("targetTotal"):
        # Prefer intact rectangles for reuse. Never move a certified prefix or retry a disputed owner.
        remaining = prior["groups"][start:]
        usable = {c: r for c, r in rows.items() if r["id"] not in excluded}
        intact = {sid for group in remaining for block in group
                  if not excluded.intersection(planner.members([block])) for sid in planner.members([block])}
        weights = {c: prior["priorityScores"][r["id"]] + (100000 if r["id"] in intact else 0)
                   for c, r in usable.items()}
        count = sum(len(planner.members(g)) for g in remaining)
        groups = prefix + planner.batches(usable, frozen, count, request["batchSize"],
                                           preferred=weights, balanced=True, urban=urban)
    else:
        groups = prefix + regroup(prior["groups"][start:], rows, frozen, excluded, request["batchSize"])
    done = {sid for group in prefix for sid in planner.members(group)}
    selected = [r for r in prior["selected"] if r["id"] in done]
    selected.extend(rows[tuple(c)] for group in groups[start:] for block in group for c in block)
    planner.expansion.check_catalog(data, catalog, selected)
    ids = {r["id"] for r in selected}
    original = {r["id"] for r in prior["selected"]}
    require(len(ids) == len(selected) == request["count"] and rejected <= original-ids and not ids & excluded,
            "Invalid repair coverage")
    if not request.get("targetTotal"):
        require(original - ids == rejected, "Repair must only replace disputed sectors")
    event = dict(previousPlan=prior["revision"], certificate=certificate, failedBuild=build,
                 auditDigest=audit, deferred=sorted(rejected), displaced=sorted(original-ids-rejected),
                 replacements=sorted(ids-original),
                 territoryRevision=territory["revision"], surveyDigests=[digest(encoded(s)) for s in surveys])
    body = {k: v for k, v in prior.items() if k != "revision"}
    body.pop("sharedContext", None)
    body.update(scale.urban_selection(urban, selected, frozen))
    return seal(dict(body, selected=selected, groups=groups, repairs=history+[event]))
