"""Spend a bounded camera budget on paired views of unresolved street fronts."""
import logging
import math

import regional_campaign as photos
import regional_facades as facades
import regional_mapillary as survey
import regional_revisit as revisit
import regional_revisit_views as views
from regional_world import digest, read, require


def priorities(index, prior, scope, limit):
    """Prefer owners with little evidence and many missing measurements."""
    history = {r["tile"]: r for r in prior["tiles"]}
    queue = []
    for tile in index["tiles"]:
        sid = tile["id"]
        missing = tile["missingPhotos"]
        if sid not in scope or not missing:
            continue
        old = history.get(sid, {})
        share = missing/tile["fronts"]
        budget = min(limit, 2*missing, max(2, math.ceil(limit*share)))
        queue.append(dict(id=sid, missing=missing, coverageGap=share, budget=budget if budget >= 2 else 0,
                          refine=bool(old.get("truncated") or old.get("targetedPass") and not old.get("newSegments")), attempts=old.get("targetedPass", 0)))
    return sorted(queue, key=lambda r: (r["attempts"], -r["coverageGap"], -r["missing"], r["id"]))


def targets(folder, entry, known):
    path = folder/(entry["id"]+".json")
    require(digest(path.read_bytes()) == entry["sha256"], "Damaged frontage data")
    tile = read(path)
    gaps = [f["wallId"] for b in tile["buildings"] for f in b["fronts"] if "appearance" not in f]
    require(tile["id"] == entry["id"] and len(set(gaps)) == len(gaps) == entry["missingPhotos"],
            "Inconsistent street front gaps")
    return set(gaps)-known


def survey_gaps(root, world, folder, prior, scope, limit, owners, token, *, recovery=False, adaptive=False, revisit_pass=False):
    index = read(folder/"index.json")
    tiles = {t["id"]: t for t in world["tiles"]}
    plan = photos.campaign(index, prior, tiles, world["revision"], limit or 24)
    queue = priorities(index, prior, scope, limit)
    if adaptive:
        from regional_campaign_scale import allocate
        queue = allocate(queue, prior, limit, owners, revisit=revisit_pass)
    report = dict(worldRevision=world["revision"], inputIndex=index["revision"], queue=queue,
                  selected=0, analyzed=0, newSegments=0, surveyed=[],
                  priorRevision=prior["revision"], measuredBefore=index["totals"]["measuredTints"],
                  complementary=[])
    if adaptive:
        report["allocated"] = sum(j["budget"] for j in queue)
        report["ownerLimit"] = owners
        report["perOwnerLimit"] = limit
    if not owners or limit < 2 or not queue:
        return prior, report
    require(token, "Camera access required")
    entries = {t["id"]: t for t in index["tiles"]}
    buildings = facades.owned(world, root)
    previous = survey.previous(prior, world["revision"], buildings)
    excluded = revisit.excluded_images(prior)
    known = {w["wallId"] for w in prior["walls"]}
    parts, wanted = {}, {}
    reserved = set(excluded)
    for job in queue:
        sid = job["id"]
        wanted[sid] = targets(folder, entries[sid], known)
        if not wanted[sid]:
            continue
        for attempt in range(2):
            try:
                options = {}
                if recovery:
                    from regional_recovery_views import RecoveryPass
                    options["follow_up"] = RecoveryPass(job["refine"])
                stats, walls, rows = views.measure(root, tiles, buildings, sid, job["budget"], token,
                                                  previous.get(sid, []), wanted[sid], reserved, job["refine"], **options)
                break
            except (RuntimeError, OSError, ValueError, KeyError, TypeError) as exc:
                logging.warning("Camera survey failed in %s (%s)", sid, type(exc).__name__)
                if attempt:
                    raise ValueError(f"Incomplete camera survey in {sid}") from None
        stats["targetedPass"] = job["attempts"]+1
        require(stats["selected"] <= job["budget"] and reserved.isdisjoint(stats["analyzedIds"]),
                "Exceeded camera budget or reused a frame")
        selected = set(stats["selectedIds"])
        require(reserved.isdisjoint(selected) and len(selected) == stats["selected"]
                and selected.issuperset(stats["analyzedIds"]), "Repeated or invalid selection")
        reserved.update(selected)
        part = photos.seal(dict(campaign=plan["revision"], report=stats, walls=walls, buildings=rows))
        photos.validate_part(part, plan, sid, buildings)
        parts[sid] = part
        report["surveyed"].append(sid)
        if recovery:
            report.setdefault("recoveryViews", {})[sid] = stats["recoveryViews"]
        for key in ("selected", "analyzed", "newSegments"):
            report[key] += stats[key]
        if len(parts) == owners:
            break
    if not parts:
        return prior, report
    # The additive collector replaces rows in place. Include first-pass owners in that order.
    first = set(parts)-{r["tile"] for r in prior["tiles"]}
    registered = {k: v for k, v in prior.items() if k != "revision"}
    registered["tiles"] = prior["tiles"] + [{"tile": sid} for sid in sorted(first)]
    result = revisit.collect(photos.seal(registered), buildings, parts, set(parts), wanted, excluded)
    result.pop("revision")
    result["priorRevision"] = prior["revision"]
    result["revisitHistory"] = sorted(reserved)
    return photos.seal(result), report
