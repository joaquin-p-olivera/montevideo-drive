"""One denser pass on borderline views, isolated from the published adaptive survey."""
from collections import Counter
import csv

import numpy as np

import regional_adaptive_diagnostics as diagnostics
import regional_adaptive_photometry as light
from regional_world import require


MAX_POINTS = 15 * 15


def borderline(sites):
    projected = sites.get("projected", 0)
    return (projected >= light.photos.MIN_SAMPLES
            and light.minimum(projected) - sites.get("retained", 0) in (1, 2))


def candidates(sector):
    """Derive eligible attempts from the original receipt alone, including on replay."""
    for wid, wall in sector["walls"].items():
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
    # Triple selection ranks views by support. A denser grid must not win on size alone.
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


def validate(part):
    sector = part["comparison"]
    expected = dict(candidates(sector))
    trials = part.get("resampling")
    require(isinstance(trials, dict) and trials.keys() == expected.keys(), "Incomplete retry coverage")
    for wid, row in trials.items():
        wall = sector["walls"][wid]
        checking = wall["group"] == "checks"
        require(isinstance(row, dict) and row.keys() == {"views", "decision"}
                and isinstance(row["views"], dict) and row["views"].keys() == expected[wid]
                and row["decision"] in (diagnostics.CHECKS if checking else diagnostics.MISSING),
                "Invalid retry decision or views")
        added = 0
        for key, record in row["views"].items():
            original = wall["views"][key]["sites"]
            validate_record(record, original)
            added += status(record, original) == "usable"
        n = added + sum(v["adaptive"] > 0 for v in wall["views"].values())
        decision = row["decision"]
        require(added or decision == wall["adaptive"], "Decision changed without new support")
        if checking:
            require(decision != "confirmed" or n >= 3, "Unsupported retry confirmation")
        else:
            require((decision == "noSamples") == (n == 0) and (decision == "singleView") == (n == 1),
                    "Unsupported retry measurement")


def transition(wall, decision):
    success = "confirmed" if wall["group"] == "checks" else "measured"
    if wall["adaptive"] == success:
        return "both" if decision == success else "lost"
    return "gained" if decision == success else "neither"


def report(path, sectors, trials):
    """View-level rows repeat the final wall decision. Summaries count each wall once."""
    totals = {group: Counter(dict.fromkeys(("both", "gained", "lost", "neither"), 0))
              for group in ("missing", "checks", "priority")}
    views = Counter(dict.fromkeys(("usable", "lowSupport", "lowResolution"), 0))
    fields = sorted(light.SAMPLES)
    with path.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(["sector", "wallId", "group", "priority", "adaptive", "trial", "transition",
                         "imageId", "status", "originalProjected", "originalRetained", "deficit",
                         "duplicates", "uniqueCenters", "equivalentSupport", *fields])
        for sid, rows in sorted(trials.items()):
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
                                     row["decision"], change, key, result, n, kept, light.minimum(n)-kept,
                                     record["duplicates"], counts["projected"], score, *(counts.get(k, "") for k in fields)])
    return {**totals, "views": views}
