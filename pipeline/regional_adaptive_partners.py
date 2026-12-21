"""Find independent second cameras for street colors still missing after dense retries."""
from collections import Counter
import csv
import math

import numpy as np

import regional_adaptive_comparison as comparison
import regional_adaptive_photometry as light
import regional_adaptive_recovery as recovery
import regional_adaptive_resampling as resampling
import regional_adaptive_selection as selection
import regional_campaign as campaign
import regional_mapillary as survey
from regional_world import require


def compatible(xy, day, other_xy, other_day):
    return (day is not None and other_day is not None and abs((day-other_day).days) <= 90
            and math.dist(xy, other_xy) >= 2)


def choose(anchors, visible, trace, images, context, blocked, limit, rows):
    """Rank before looking at any colors. A wall gets at most one attempt."""
    if not anchors or not limit:
        return {}
    candidates = {}
    for key, hits in visible.items():
        if key in blocked:
            continue
        eligible = {k for k in hits & anchors.keys()
                    if compatible(anchors[k]["xy"], anchors[k]["date"], trace.positions[key], trace.dates[key])}
        if eligible:
            candidates[key] = eligible
            for k in eligible:
                rows[k]["status"] = "budget"

    chosen = {}
    # Cap local 3-D tests as well as transfers on dense sequences.
    remaining = 16*limit
    while candidates and remaining and len(chosen) < limit:
        def score(key):
            walls = candidates[key]
            days = sum(abs((anchors[k]["date"]-trace.dates[key]).days) for k in walls)
            spacing = sum(min(10., math.dist(anchors[k]["xy"], trace.positions[key])) for k in sorted(walls))
            return len(walls), -days, spacing, key

        key = max(candidates, key=score)
        passed = set()
        for k in sorted(candidates.pop(key)):
            if not remaining:
                rows[k]["status"] = "budget"
                continue
            remaining -= 1
            if selection.viable(images[key], *context, {k}):
                passed.add(k)
            else:
                rows[k]["status"] = "previewFailed"
        if passed:
            chosen[key] = sorted(passed)
            candidates = {j: hits-passed for j,hits in candidates.items() if hits-passed}
    for hits in candidates.values():
        for k in hits:
            rows[k]["status"] = "budget"
    return chosen


def verdict(votes):
    a, b = votes
    if not compatible(a["xy"], recovery.capture_day(a["captured_at"]),
                      b["xy"], recovery.capture_day(b["captured_at"])):
        return "incompatible", None
    return resampling.assess(votes)


def acquire(focus, observations, retries, visible, trace, images, context, blocked, limit, token, camera_for,
            photometry):
    anchors = {k: observations[k][0] for k,wid in focus.items() if len(observations.get(k, ())) == 1
               and retries.get(wid, {}).get("decision", "singleView") == "singleView"}
    rows = {k: dict(anchor=a["id"], status="noCandidate" if a["date"] else "undated") for k,a in anchors.items()}
    chosen = choose(anchors, visible, trace, images, context, blocked, limit, rows)
    frames = {}
    terrain, scene, blockers = context
    items = [images[key] for key in chosen]
    results = survey.stream_images(items, token) if items else ()
    for (key, targets), result in zip(chosen.items(), results, strict=True):
        for k in targets:
            rows[k].update(partner=key, status="unavailable")
        frames[key] = None
        if isinstance(result, str):
            continue
        meta, image = result
        require(str(meta["id"]) == key, "Mismatched partner identity")
        camera = camera_for(meta, image, terrain)
        if not np.isfinite(camera.c).all():
            continue
        stats, sites = Counter(), {}
        samples = {k: comparison.observation(meta, camera, values)
                   for k,*values in light.measure(camera, image, scene, blockers, stats, sites) if k in targets}
        photometry.update(stats)
        frames[key] = comparison.frame(stats)
        trace.photos["missingOnly" if samples else "noTargetSamples"] += 1
        for k in targets:
            row = rows[k]
            row.update(sites=sites.get(k, {}), votes=[], status="noSupport")
            if k in samples:
                pair = [anchors[k], samples[k]]
                row["votes"] = resampling.evidence(pair)
                row["status"], estimate = verdict(row["votes"])
                if estimate is not None:
                    observations[k] = pair
    return {"frames": frames, "walls": {focus[k]: row for k,row in rows.items()}}


def decisions(data):
    return {wid: row["status"] for wid,row in data.get("walls", {}).items()
            if row["status"] in ("measured", "colorRejected")}


def eligible(base, retries):
    """Derive remaining single-view targets from the two preceding passes."""
    return {wid for wid,w in base["walls"].items() if w["group"] == "missing"
            and retries.get(wid, {}).get("decision", w["adaptive"]) == "singleView"}


def validate(part, policy, limit, excluded):
    budget = policy.get("partnerLimit", 0)
    require(("partners" in part) == bool(budget), "Missing or unexpected partner evidence")
    if not budget:
        return
    data = part["partners"]
    report = part["report"]
    base = part["comparison"]
    attempts, rows = data["frames"], data["walls"]
    expected = eligible(base, part["resampling"])
    blocked = set(base["frames"])
    blocked.update(p["original"] for p in part.get("controls", ()))
    blocked.update(p["replacement"] for p in part.get("controls", ()))
    require(isinstance(attempts, dict) and isinstance(rows, dict)
            and all(isinstance(row, dict) for row in rows.values())
            and data.keys() == {"frames", "walls"} and rows.keys() == expected
            and attempts.keys() == {r["partner"] for r in rows.values() if "partner" in r}
            and attempts.keys().isdisjoint(blocked) and attempts.keys().isdisjoint(excluded)
            and all(isinstance(key, str) and key.isascii() and key.isdigit() for key in attempts)
            and len(attempts) <= budget and len(base["frames"]) <= report["selected"]-len(attempts) <= limit-budget
            and sum(f is None for f in attempts.values()) == report["skipped"].get("partner-unavailable", 0),
            "Invalid partner allocation")
    published = {w["wallId"]:w for w in part["walls"]}
    for wid,row in rows.items():
        anchor = row["anchor"]
        views = base["walls"][wid]["views"]
        require({k for k,v in views.items() if v["adaptive"]} == {anchor}, "Invalid partner anchor")
        fields = {"anchor", "status"}
        if "partner" not in row:
            require(row.keys() == fields and row["status"] in {"undated","noCandidate","previewFailed","budget"},
                    "Invalid partner omission")
            continue
        fields.add("partner")
        key = row["partner"]
        if attempts[key] is None:
            require(row.keys() == fields and row["status"] == "unavailable", "Invalid partner failure")
            continue
        votes = row["votes"]
        require(row.keys() == fields | {"votes","sites"} and isinstance(votes, list)
                and len(votes) in (0,2) and isinstance(row["sites"], dict), "Invalid partner evidence")
        counts = row["sites"]
        comparison.validate_frame(attempts[key])
        comparison.validate_view(dict(legacy=0, adaptive=counts.get("retained", 0) if votes else 0,
                                      sites=counts), attempts[key])
        if not votes:
            require(row["status"] == "noSupport", "Unsupported partner decision")
            continue
        require(counts.get("retained", 0) > 0, "Partner vote without samples")
        resampling.validate_votes(votes, {anchor:views[anchor]["adaptive"], key:counts["retained"]}, anchor)
        if wid in part["resampling"]:
            require(part["resampling"][wid]["votes"] == votes[:1], "Partner changed retry anchor")
        status, estimate = verdict(votes)
        require(status == row["status"] and (wid in published) == (estimate is not None),
                "Inconsistent partner decision")
        if estimate is not None:
            require(all(published[wid].get(k) == v for k,v in estimate.items()), "Unverified partner color")


def publish(dest, parts, revision):
    sectors = {sid: part["partners"] for sid,part in parts.items() if "partners" in part}
    totals, outcomes = Counter(attempted=0, analyzed=0, eligible=0), Counter()
    with (dest/"partners.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(["sector","wallId","anchor","partner","status","baselineM","days","samples"])
        for sid,data in sorted(sectors.items()):
            totals.update(attempted=len(data["frames"]), analyzed=sum(v is not None for v in data["frames"].values()),
                          eligible=len(data["walls"]))
            for wid,row in sorted(data["walls"].items()):
                outcomes[row["status"]] += 1
                values = ["","",""]
                if row.get("votes"):
                    a,b = row["votes"]
                    first, second = (recovery.capture_day(v["captured_at"]) for v in (a, b))
                    days = abs((first-second).days) if first and second else ""
                    values = [round(math.dist(a["xy"], b["xy"]), 3), days, b["samples"]]
                writer.writerow([sid,wid,row["anchor"],row.get("partner",""),row["status"],*values])
    summary = dict(totals, outcomes=outcomes, recovered=outcomes["measured"])
    campaign.atomic(dest/"partners.json", campaign.seal(dict(schemaVersion=1, resampling=revision,
                                                             sectors=sectors, summary=summary)))
    return summary
