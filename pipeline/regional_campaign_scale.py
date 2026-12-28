"""Select the next connected frontier and allocate bounded camera passes."""
from regional_world import require


URBAN_FIRST = "urban-first-v1"
URBAN_STEP = 50
URBAN_MILESTONES = range(500, 1001, URBAN_STEP)


def check_milestone(plan, target):
    request = plan["request"]
    urban = plan["urbanSelection"]
    require(target in URBAN_MILESTONES[1:] and request["targetTotal"] == target
            and request.get("urbanOnly") is True and request.get("selectionPolicy") == URBAN_FIRST
            and request["count"] == urban["urbanSectors"] == URBAN_STEP
            and urban["baseline"] == target - URBAN_STEP and not urban["otherSectors"],
            "Expected a complete urban milestone plan")


def frontier(plan, count, *, urban_first=False):
    """Inspect the nearest complete rings, leaving alternatives for disputed owners."""
    cells = [t for t in plan["tiles"] if t["status"] == "survey" and t["edgeSteps"] is not None]
    require(2 <= count <= 256 and len(cells) >= count, "Insufficient reachable sectors for target")
    rings = sorted(t["edgeSteps"] for t in cells)
    depth = max(2, rings[min(len(cells), count*3)-1])
    if urban_first:
        # Keep potential bridges. Cap additional WFS work at one complete ring.
        urban = [t["edgeSteps"] for t in cells if t["zonesM2"].get("urban", 0) > 0]
        if sum(step <= depth for step in urban) < min(len(urban), count*3):
            depth += 1
    return sorted(t["id"] for t in cells if t["edgeSteps"] <= depth)


def urban_areas(request, territory):
    """Positive municipal intersection matches the territorial capacity inventory."""
    policy = request.get("selectionPolicy")
    if policy is None:
        return None
    require(policy == URBAN_FIRST, "Unknown territorial selection policy")
    return {tuple(t["index"]): t["zonesM2"].get("urban", 0) for t in territory["tiles"]}


def urban_selection(areas, selected, certified):
    if areas is None:
        return {}
    added = {r["id"]: areas[tuple(r["index"])] for r in selected}
    outside = sorted(sid for sid, area in added.items() if not area)
    # After a repair, certified includes the immutable prefix of this same campaign.
    baseline = certified - {tuple(r["index"]) for r in selected}
    return dict(urbanSelection=dict(baseline=sum(areas[c] > 0 for c in baseline),
                                    total=sum(area > 0 for area in areas.values()),
                                    urbanSectors=len(added)-len(outside), otherSectors=outside,
                                    urbanAreaM2=round(sum(added.values()), 6)))


def rank(plan, rows, demand):
    """One owner request carries the same weight as half an unserved urban cell."""
    districts = plan["neighborhoods"]
    scores = {}
    for t in plan["tiles"]:
        cell = tuple(t["index"])
        if cell not in rows:
            continue
        deficit = sum(area * (1 - districts[k]["certifiedM2"]/districts[k]["areaM2"])
                      for k, area in t["neighborhoodsM2"].items() if districts[k]["areaM2"])
        urban = t["zonesM2"].get("urban", 0)
        full = plan["grid"]["tileSizeMeters"]**2
        scores[cell] = 100*demand.get(cell, 0) + round(100*(deficit+urban)/full)
    return scores


def allocate(queue, prior, limit, owners, *, revisit):
    """Give every selected owner a pair, then spend pairs by marginal unresolved demand."""
    reports = {r["tile"]: r for r in prior["tiles"]}
    jobs = []
    for item in queue:
        sid = item["id"]
        counts = reports.get(sid, {}).get("recoveryViews", {}).get("counts", {})
        pairs = counts.get("pair-outside-budget", 0)
        singles = counts.get("single-sample", 0)
        weight = item["missing"] + 3*pairs + 2*singles if revisit else item["missing"]
        cap = min(limit, 2*item["missing"]) // 2 * 2
        if cap:
            jobs.append(dict(item, weight=weight, cap=cap, budget=0, refine=revisit or item["refine"]))
    jobs.sort(key=lambda j: (-j["weight"], j["attempts"], j["id"]))
    jobs = jobs[:owners]
    # First pass uses up to two thirds of the per-owner ceilings across the batch.
    # Follow-up capacity is a separate explicit owner budget.
    pool = len(jobs)*(limit//2 if revisit else max(1, limit//3))
    for job in jobs:
        job["budget"] = 2
    for _ in range(pool-len(jobs)):
        available = [j for j in jobs if j["budget"] < j["cap"]]
        if not available:
            break
        winner = max(available, key=lambda j: j["weight"]/(j["budget"]+2))
        winner["budget"] += 2
    return jobs


def progress(plan, receipt):
    """Reconcile a complete or resumed campaign using the certified batch history."""
    request = plan["request"]
    if request.get("urbanOnly"):
        check_milestone(plan, request["targetTotal"])
    limit = request["photoLimit"]
    initial = request["targetTotal"] - request["count"]
    selected = {t["id"] for t in plan["selected"]}
    require(len(selected) == len(plan["selected"]) == request["count"]
            and selected <= set(request["frontier"]), "Invalid expansion selection")
    done, rows = set(), []
    for record in receipt["history"]:
        ids, proof = set(record["added"]), record["verification"]
        camera = record["walls"]["camera"]
        require(len(ids) == len(record["added"]) and ids <= selected and done.isdisjoint(ids)
                and proof["priorTiles"] == initial + len(done)
                and proof["totalTiles"] == initial + len(done) + len(ids), "Expansion history drift")
        ceiling = 2*len(ids)*max(1, limit//3) if limit >= 2 else 0
        require(0 <= camera["analyzed"] <= camera["selected"] <= camera["allocated"] <= ceiling,
                "Invalid first-pass budget")
        done.update(ids)
        rows.append(dict(owners=sorted(ids), total=proof["totalTiles"], camera=camera,
                         buildings=proof["addedBuildings"], props=proof["addedProps"],
                         routePeakBytes=proof["browserRoute"]["residentAndReservedBytes"]["maximum"]))
    require(receipt["complete"] == (done == selected), "Inconsistent target completion")
    coverage = {}
    if request.get("selectionPolicy") == URBAN_FIRST:
        urban = plan["urbanSelection"]
        outside = set(urban["otherSectors"])
        require(outside <= selected and len(selected-outside) == urban["urbanSectors"]
                and 0 <= urban["baseline"] <= initial
                and urban["baseline"]+urban["urbanSectors"] <= urban["total"], "Invalid urban coverage")
        coverage["urban"] = dict(reached=urban["baseline"]+len(done-outside), total=urban["total"],
                                 added=len(done-outside), otherAdded=sorted(done & outside))
    return dict(initial=initial, target=request["targetTotal"], reached=initial+len(done), **coverage,
                remaining=sorted(selected-done), batches=rows, repairs=len(plan.get("repairs", [])),
                camera={k: sum(t["camera"][k] for t in rows)
                        for k in ("allocated", "selected", "analyzed", "newSegments")})
