"""Selective second pass and replayable color evidence for single-view street walls."""
from collections import Counter
import csv
import math

import numpy as np

import regional_adaptive_diagnostics as diagnostics
import regional_adaptive_photometry as light
import regional_adaptive_recovery as recovery
from regional_world import require


MAX_POINTS = 15 * 15


def borderline(sites):
    projected = sites.get("projected", 0)
    return (projected >= light.photos.MIN_SAMPLES
            and light.minimum(projected) - sites.get("retained", 0) in (1, 2))


def candidates(sector):
    """Derive eligible attempts from the original receipt alone, including on replay."""
    for wid, wall in sector["walls"].items():
        if wall["group"] != "missing" or wall["adaptive"] != "singleView":
            continue
        keys = {key for key, view in wall["views"].items()
                if borderline(view["sites"]) and not sector["frames"][key]["fewWalls"]}
        if keys:
            yield wid, keys


def unique_centers(uv, blocked):
    """A source pixel votes once. If any ray to that pixel is blocked, discard it."""
    centers, inverse = np.unique(uv.astype(int), axis=0, return_inverse=True)
    hidden = np.zeros(len(centers), dtype=bool)
    np.logical_or.at(hidden, inverse.ravel(), blocked)
    return centers, hidden


def equivalent_support(retained, unique, original):
    # A denser grid must not increase a building representative's rank on size alone.
    return max(light.photos.MIN_SAMPLES, (retained*original + unique-1)//unique)


class Frame:
    def __init__(self, focus):
        self.focus = focus
        self.attempts = {}
        self.usable = {}

    def run(self, camera, image, scene, obstacles, sites, sky, gain, reference):
        # Freeze the coarse exposure reference, including when a retry succeeds.
        for k, original in sites.items():
            if k not in self.focus or not borderline(original):
                continue
            points = light.sample_points(k, camera, scene, dense=True)
            uv, valid = camera.project(points)
            blocked = obstacles.blocked(camera.c, points[valid])
            centers, hidden = unique_centers(uv[valid], blocked)
            counts = Counter()
            self.attempts[k] = {"duplicates": int(valid.sum())-len(centers), "sites": counts}
            if len(centers) <= original["projected"]:
                counts["projected"] = len(centers)
                continue
            result = light.sample(image, centers, hidden, sky, gain, counts)
            if result is not None:
                color, count, brick = result
                lum = color @ light.LUMA
                score = equivalent_support(count, len(centers), original["projected"])
                self.usable[k] = (color/lum, lum/reference, score, brick)


def status(record, original):
    counts = record["sites"]
    if counts["projected"] <= original["projected"]:
        return "lowResolution"
    if counts["retained"] < light.minimum(counts["projected"]):
        return "lowSupport"
    return "usable"


def validate_record(record, original):
    require(isinstance(record, dict) and record.keys() == {"duplicates", "sites"}
            and isinstance(record["sites"], dict), "Invalid retry record")
    counts, duplicates = record["sites"], record["duplicates"]
    require(type(duplicates) is int and duplicates >= 0
            and all(type(n) is int and n >= 0 for n in counts.values())
            and counts.get("projected", 0) > 0
            and original["projected"] <= counts["projected"] + duplicates <= MAX_POINTS,
            "Invalid retry grid")
    if counts["projected"] <= original["projected"]:
        require(counts.keys() == {"projected"}, "Reused pixels in retry")
    else:
        require(counts.keys() == light.SAMPLES | {"projected"}
                and sum(counts[k] for k in light.SAMPLES) == counts["projected"],
                "Inconsistent retry sites")


def evidence(samples):
    """Retain one color vote per image and offsets from the original camera, never pixels."""
    origin = samples[0]["xy"]
    return [{"id": s["id"], "xy": [float(a-b) for a,b in zip(s["xy"], origin, strict=True)],
             "chroma": list(map(float, s["chroma"])), "rel": float(s["rel"]),
             "brick": float(s["brick"]), "samples": int(s["samples"]),
             "rotation": s["rotation"], "captured_at": s["captured_at"]} for s in samples]


def assess(rows):
    """Use the normal estimator and veto a color outlier hidden by a majority."""
    estimate = light.survey.summarize(rows)
    if estimate is None:
        return diagnostics.missing_reason(rows, False), None
    chroma = np.asarray([r["chroma"] for r in rows])
    if (np.max(np.abs(chroma - np.median(chroma, axis=0))) > .06
            or recovery.clipping_hides_drift(estimate, rows)):
        return "colorRejected", None
    return "measured", estimate


def validate_votes(rows, support, anchor):
    def finite(n):
        return type(n) in (int, float) and math.isfinite(n)

    fields = {"id", "xy", "chroma", "rel", "samples", "brick", "rotation", "captured_at"}
    require(isinstance(rows, list) and len(rows) == len(support)
            and all(isinstance(r, dict) and r.keys() == fields for r in rows)
            and {r["id"] for r in rows} == support.keys()
            and rows[0]["id"] == anchor and rows[0]["xy"] == [0, 0], "Invalid retry sources")
    for r in rows:
        chroma = r["chroma"]
        require(type(r["samples"]) is int and r["samples"] == support[r["id"]]
                and type(r["rotation"]) is bool and (r["captured_at"] is None or finite(r["captured_at"]))
                and isinstance(r["xy"], list) and len(r["xy"]) == 2 and all(map(finite, r["xy"]))
                and isinstance(chroma, list) and len(chroma) == 3 and all(finite(c) and c > 0 for c in chroma)
                and abs(chroma @ light.LUMA - 1) < 1e-6
                and finite(r["rel"]) and r["rel"] > 0 and finite(r["brick"]) and 0 <= r["brick"] <= 1,
                "Invalid retry color vote")


def vote_support(wall, records):
    support = {key:v["adaptive"] for key,v in wall["views"].items() if v["adaptive"]}
    require(len(support) == 1, "Retry needs one original view")
    anchor = next(iter(support))
    for key, record in records.items():
        original = wall["views"][key]["sites"]
        validate_record(record, original)
        if status(record, original) == "usable":
            counts = record["sites"]
            support[key] = equivalent_support(counts["retained"], counts["projected"], original["projected"])
    return support, anchor


def validate(part):
    sector = part["comparison"]
    expected = dict(candidates(sector))
    retries = part.get("resampling")
    require(isinstance(retries, dict) and retries.keys() == expected.keys(), "Incomplete retry coverage")
    published = {w["wallId"]: w for w in part["walls"]}
    for wid, row in retries.items():
        wall = sector["walls"][wid]
        require(isinstance(row, dict) and row.keys() == {"views", "decision", "votes"}
                and isinstance(row["views"], dict) and row["views"].keys() == expected[wid],
                "Invalid retry decision or views")
        support, anchor = vote_support(wall, row["views"])
        validate_votes(row["votes"], support, anchor)
        decision, estimate = assess(row["votes"])
        gained = part.get("partners", {}).get("walls", {}).get(wid, {}).get("status") == "measured"
        require(decision == row["decision"] and (wid in published) == (estimate is not None or gained),
                "Inconsistent retry verdict")
        if estimate is not None:
            require(all(published[wid].get(k) == v for k,v in estimate.items()), "Unverified retry color")


def transition(wall, decision):
    success = "confirmed" if wall["group"] == "checks" else "measured"
    if wall["adaptive"] == success:
        return "both" if decision == success else "lost"
    return "gained" if decision == success else "neither"


def report(path, sectors, retries, decisions=None):
    """View-level rows repeat the final wall decision. Summaries count each wall once."""
    totals = {group: Counter(dict.fromkeys(("both", "gained", "lost", "neither"), 0))
              for group in ("missing", "checks", "priority")}
    views = Counter(dict.fromkeys(("usable", "lowSupport", "lowResolution"), 0))
    fields = sorted(light.SAMPLES)
    with path.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(["sector", "wallId", "group", "priority", "adaptive", "published", "transition", "afterRetry",
                         "imageId", "status", "originalProjected", "originalRetained", "deficit",
                         "duplicates", "uniqueCenters", "equivalentSupport", *fields])
        for sid, rows in sorted(retries.items()):
            for wid, row in sorted(rows.items()):
                wall = sectors[sid]["walls"][wid]
                change = transition(wall, row["decision"])
                totals[wall["group"]][change] += 1
                if wall["priority"]:
                    totals["priority"][change] += 1
                for key, record in sorted(row["views"].items()):
                    original = wall["views"][key]["sites"]
                    result = status(record, original)
                    views[result] += 1
                    n, kept = original["projected"], original["retained"]
                    counts = record["sites"]
                    score = (equivalent_support(counts["retained"], counts["projected"], n)
                             if result == "usable" else "")
                    writer.writerow([sid, wid, wall["group"], wall["priority"], wall["adaptive"],
                                     (decisions or {}).get(sid, {}).get(wid, row["decision"]), change,
                                     row["decision"], key, result, n, kept, light.minimum(n)-kept,
                                     record["duplicates"], counts["projected"], score, *(counts.get(k, "") for k in fields)])
    return {**totals, "views": views}
