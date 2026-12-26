"""Select the next connected frontier and allocate bounded camera passes."""
from regional_world import require


def frontier(plan, count):
    """Inspect the nearest complete rings, leaving alternatives for disputed owners."""
    cells = [t for t in plan["tiles"] if t["status"] == "survey" and t["edgeSteps"] is not None]
    require(2 <= count <= 256 and len(cells) >= count, "Insufficient reachable sectors for target")
    rings = sorted(t["edgeSteps"] for t in cells)
    depth = max(2, rings[min(len(cells), count*3)-1])
    return sorted(t["id"] for t in cells if t["edgeSteps"] <= depth)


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
    return dict(initial=initial, target=request["targetTotal"], reached=initial+len(done),
                remaining=sorted(selected-done), batches=rows, repairs=len(plan.get("repairs", [])),
                camera={k: sum(t["camera"][k] for t in rows)
                        for k in ("allocated", "selected", "analyzed", "newSegments")})
