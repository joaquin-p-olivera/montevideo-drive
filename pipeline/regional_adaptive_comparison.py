"""Paired color measurements on one acquisition. Only adaptive samples reach the index."""
from collections import Counter, defaultdict
from copy import copy
import csv
import math

import numpy as np

import regional_adaptive_diagnostics as diagnostics
import regional_adaptive_photometry as photometry
import regional_adaptive_recovery as recovery
import regional_adaptive_resampling as resampling
import regional_mapillary as survey
from regional_world import require


def check(k, wall, samples, trace, selected, analyzed):
    reason, rows = recovery.assess(wall, samples)
    if reason == "insufficientSamples":
        reason = trace.shortfall(k, wall, selected, analyzed)
    return reason, rows


def observation(meta, camera, measurement):
    chroma, rel, samples, brick = measurement
    stamp = meta.get("captured_at")
    return {"id": str(meta["id"]), "xy": camera.c[:2], "chroma": chroma, "rel": rel,
            "samples": samples, "brick": brick, "date": recovery.capture_day(stamp),
            "captured_at": stamp, "rotation": bool(meta.get("computed_rotation"))}


def frame(stats):
    return {"balance": next(name for name in photometry.FRAMES if stats[name]),
            "fewWalls": bool(stats["fewWalls"])}


def validate_frame(frame):
    require(isinstance(frame, dict) and frame.keys() == {"balance", "fewWalls"}
            and frame["balance"] in photometry.FRAMES and type(frame["fewWalls"]) is bool
            and not (frame["fewWalls"] and frame["balance"] == "poorReference"), "Invalid paired frame")


class Comparison:
    """Keep only scalar differences, support and categorical diagnostics in receipts."""

    def __init__(self, focus, checks=()):
        self.focus = focus
        self.legacy = defaultdict(list)
        self.views = defaultdict(dict)
        self.frames = {}
        self.light = Counter()
        self.missing = focus.keys() - set(checks)
        self.pending = {}

    def measure(self, meta, camera, image, scene, blockers):
        key = str(meta["id"])
        require(key not in self.frames, "Duplicate comparison frame")
        # The legacy panorama sweep assigns camera.fwd for each heading.
        control = {k: observation(meta, camera, values)
                   for k, *values in survey.measure(copy(camera), image, scene) if k in self.focus}
        sites, stats = {}, Counter()

        def defer(sky, gain, reference):
            # The number of usable views is known only after the last frame.
            marginal = {k: v for k,v in sites.items() if k in self.missing and resampling.borderline(v)}
            if marginal:
                self.pending[key] = (meta, camera, image, marginal, sky, gain, reference)

        current = {k: observation(meta, camera, values)
                   for k, *values in photometry.measure(camera, image, scene, blockers, stats, sites, retry=defer)
                   if k in self.focus}
        self.light.update(stats)
        self.frames[key] = frame(stats)
        for k in (sites.keys() & self.focus.keys()) | control.keys() | current.keys():
            old, new = control.get(k), current.get(k)
            if old:
                self.legacy[k].append(old)
            view = {"legacy": old["samples"] if old else 0, "adaptive": new["samples"] if new else 0,
                    "sites": sites.get(k, {})}
            if old and new:
                view["chromaDelta"] = round(float(np.max(np.abs(old["chroma"]-new["chroma"]))), 6)
                view["exposureDelta"] = round(float(abs(old["rel"]-new["rel"])), 6)
            self.views[k][key] = view
        return current

    def recover(self, observations, scene, blockers):
        """Freeze the eligible set before any extra view can change the decision."""
        eligible = {k for k in self.missing if len(observations.get(k, ())) == 1}
        attempts, extra = defaultdict(dict), defaultdict(list)
        while self.pending:
            key, (meta, camera, image, sites, sky, gain, reference) = self.pending.popitem()
            if eligible.isdisjoint(sites):
                continue
            retry = resampling.Frame(eligible)
            retry.run(camera, image, scene, blockers, sites, sky, gain, reference)
            for k, record in retry.attempts.items():
                attempts[k][key] = record
            for k, measurement in retry.usable.items():
                extra[k].append(observation(meta, camera, measurement))
        result = {}
        for k, records in attempts.items():
            combined = observations[k] + sorted(extra[k], key=lambda s: s["id"])
            votes = resampling.evidence(combined)
            reason, estimate = resampling.assess(votes)
            if estimate is not None:
                observations[k] = combined
            result[self.focus[k]] = {"views": records, "decision": reason, "votes": votes}
        return result

    def finish(self, checks, reasons, missing, trace, selected, priority):
        walls = {}
        for k, wid in self.focus.items():
            old = self.legacy.get(k, [])
            if k in checks:
                legacy, _ = check(k, checks[k], old, trace, selected, self.frames)
                adaptive = reasons[wid]
            else:
                legacy = diagnostics.missing_reason(old, survey.summarize(old) is not None)
                adaptive = missing[wid]
            views = self.views[k]
            # A predicted view can miss the wall after calibration.
            for key in self.frames.keys() & set(trace.candidates.get(k, ())):
                views.setdefault(key, {"legacy": 0, "adaptive": 0, "sites": {}})
            walls[wid] = {"legacy": legacy, "adaptive": adaptive, "views": views,
                          "group": "checks" if k in checks else "missing", "priority": wid in priority}
        return {"frames": self.frames, "walls": walls}


def outcome(old, new):
    if old and new:
        return "both"
    if old:
        return "legacyOnly"
    return "adaptiveOnly" if new else "neither"


def wall_outcome(row):
    success = "confirmed" if row["group"] == "checks" else "measured"
    return outcome(row["legacy"] == success, row["adaptive"] == success)


def stage(view, frame):
    if view["adaptive"]:
        return "used"
    if frame["balance"] == "poorReference":
        return "poorReference"
    sites = view["sites"]
    if not sites:
        return "noGrid"
    if not supported(sites):
        return "lowSupport"
    return "fewWalls"


def supported(sites):
    kept = sites.get("retained", 0)
    return kept >= photometry.minimum(sites.get("projected", 0))


def write_csv(path, sectors, retries=None, decisions=None):
    """One sortable row per target, including zero-view walls. Never include photo URLs."""
    stages = ("poorReference", "noGrid", "lowSupport", "fewWalls")
    counts = ("projected", *sorted(photometry.SAMPLES))
    with path.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(["sector", "wallId", "group", "priority", "outcome", "legacy", "adaptive", "published",
                         "legacyViews", "adaptiveViews", "sharedViews", "medianChromaDelta",
                         "medianExposureDelta", *stages, *counts])
        for sid, sector in sorted(sectors.items()):
            for wid, row in sorted(sector["walls"].items()):
                views = row["views"]
                shared = [v for v in views.values() if v["legacy"] and v["adaptive"]]
                medians = [round(float(np.median([v[k] for v in shared])), 6) if shared else ""
                           for k in ("chromaDelta", "exposureDelta")]
                losses = Counter(stage(v, sector["frames"][key]) for key,v in views.items())
                sites = Counter()
                for view in views.values():
                    sites.update(view["sites"])
                published = (retries or {}).get(sid, {}).get(wid, {}).get("decision", row["adaptive"])
                published = (decisions or {}).get(sid, {}).get(wid, published)
                writer.writerow([sid, wid, row["group"], row["priority"], wall_outcome(row),
                                 row["legacy"], row["adaptive"], published, sum(v["legacy"] > 0 for v in views.values()),
                                 losses["used"], len(shared), *medians, *(losses[k] for k in stages),
                                 *(sites[k] for k in counts)])


def summarize(sectors):
    """Count outcomes on walls separately from paired, usable wall-image observations."""
    results = {k: Counter(dict.fromkeys(("both", "legacyOnly", "adaptiveOnly", "neither"), 0))
               for k in ("checks", "missing", "priority", "views")}
    deltas = defaultdict(list)
    for sector in sectors.values():
        for row in sector["walls"].values():
            state = wall_outcome(row)
            results[row["group"]][state] += 1
            if row["priority"]:
                results["priority"][state] += 1
            for view in row["views"].values():
                state = outcome(view["legacy"], view["adaptive"])
                results["views"][state] += 1
                if state == "both":
                    for field in ("chromaDelta", "exposureDelta"):
                        deltas[field].append(view[field])
    results["medianAbsoluteDelta"] = {k: round(float(np.median(v)), 6) for k,v in deltas.items()}
    return results


def validate_view(view, frame):
    """Check site conservation and whether the adaptive sample could reach the estimator."""
    old, new = view["legacy"], view["adaptive"]
    counts = view["sites"]
    fields = {"legacy", "adaptive", "sites"}
    if old and new:
        fields.update(("chromaDelta", "exposureDelta"))
    require(view.keys() == fields and all(type(view[k]) in (float, int) and math.isfinite(view[k])
            and view[k] >= 0 for k in fields if k.endswith("Delta")), "Invalid paired deltas")
    minimum = survey.photos.MIN_SAMPLES
    require(all(type(n) is int and (n == 0 or minimum <= n <= 64) for n in (old, new))
            and counts.keys() <= photometry.SAMPLES | {"projected"}
            and all(type(n) is int and n > 0 for n in counts.values()), "Invalid paired sample counts")
    total, kept = counts.get("projected", 0), counts.get("retained", 0)
    require((not counts or minimum <= total <= 64 and frame["balance"] != "poorReference")
            and sum(counts.get(k, 0) for k in photometry.SAMPLES) == total
            and new == (kept if supported(counts) and not frame["fewWalls"] else 0), "Invalid paired support")


def validate(part, targets, policy):
    data = part.get("comparison")
    report = part["report"]
    diag = report["diagnostics"]
    light = diag["photometry"]
    extra = part.get("partners", {})
    additional = {key:f for key,f in extra.get("frames", {}).items() if f is not None}
    require(isinstance(data, dict) and data.keys() == {"frames", "walls"}
            and data["walls"].keys() == targets and data["frames"].keys() | additional.keys() == set(report["analyzedIds"])
            and len(data["frames"]) + len(additional) == report["analyzed"], "Incomplete paired diagnostics")
    frames = data["frames"]
    all_frames = {**frames, **additional}
    for frame in all_frames.values():
        validate_frame(frame)
    balances = Counter(frame["balance"] for frame in all_frames.values())
    require(all(balances[k] == light.get(k, 0) for k in photometry.FRAMES)
            and sum(frame["fewWalls"] for frame in all_frames.values()) == light.get("fewWalls", 0),
            "Inconsistent paired frames")
    retries = part.get("resampling")
    require(isinstance(retries, dict) and all(isinstance(r, dict) and r.get("decision") in diagnostics.MISSING
            for r in retries.values()), "Invalid retry decisions")
    priority = set(policy.get("priority", []))
    missing, sites = Counter(), Counter()
    hits = {"checks": set(), "missing": set()}
    measured = {w["wallId"]: w for w in part["walls"] if w["wallId"] in part["details"]}
    for wid, row in data["walls"].items():
        partner = extra.get("walls", {}).get(wid, {})
        is_check = wid in diag["checks"]
        allowed = diagnostics.CHECKS if is_check else diagnostics.MISSING
        require(row.keys() == {"group", "priority", "views", "legacy", "adaptive"}
                and row["priority"] is (wid in priority) and row["group"] == ("checks" if is_check else "missing")
                and row["views"].keys() <= frames.keys()
                and row["legacy"] in allowed and row["adaptive"] in allowed, "Invalid wall comparison")
        if is_check:
            require(row["adaptive"] == diag["checks"][wid], "Mismatched paired check")
        else:
            final = retries.get(wid, {}).get("decision", row["adaptive"])
            if partner.get("status") in ("measured", "colorRejected"):
                final = partner["status"]
            missing[final] += 1
            require((wid in part["details"]) == (final == "measured"), "Mismatched paired measurement")
        for key, view in row["views"].items():
            validate_view(view, frames[key])
            sites.update(view["sites"])
        used = {key for key,view in row["views"].items() if view["adaptive"]}
        hits[row["group"]].update(used)
        if partner.get("votes"):
            hits["missing"].add(partner["partner"])
        sites.update(partner.get("sites", {}))
        if wid in measured and wid not in retries and not partner:
            require(used == {source["imageId"] for source in measured[wid]["sources"]},
                    "Unpaired measurement sources")
        if wid in part["colorChecks"]:
            require(all(s["id"] in used and row["views"][s["id"]]["adaptive"] == s["samples"]
                        for s in part["colorChecks"][wid]), "Unsupported color comparison")
        for method in ("legacy", "adaptive"):
            n = sum(view[method] > 0 for view in row["views"].values())
            if is_check:
                require(row[method] != "confirmed" or n >= 3, "Unsupported paired corroboration")
            else:
                require((row[method] == "noSamples") == (n == 0)
                        and (row[method] == "singleView") == (n == 1), "Unsupported paired measurement")
    checks, fresh = hits["checks"], hits["missing"]
    if "preflight" in diag:
        screen = diag["preflight"]
        require(screen["withSamples"] == len(set(screen["analyzedIds"]) & (fresh | checks)),
                "Inconsistent preflight outcomes")
    outcomes = {"checkOnly": len(checks-fresh), "missingOnly": len(fresh-checks),
                "both": len(checks & fresh), "noTargetSamples": len(all_frames.keys() - checks - fresh)}
    require(all(diag["photos"].get(k, 0) == n for k,n in outcomes.items()), "Unpaired image outcomes")
    require(missing == diag["missing"] and all(n <= light.get(k, 0) for k,n in sites.items()),
            "Inconsistent paired counters")
