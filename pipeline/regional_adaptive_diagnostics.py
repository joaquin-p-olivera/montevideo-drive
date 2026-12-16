"""Account for unique inventory images per sector and each attempted street wall."""
from collections import Counter, defaultdict
from itertools import combinations
import math

import regional_adaptive_recovery as recovery
from regional_world import require


FILTERS = {"history", "invalidLocation", "outsideContext", "invalidHeading", "noVisibleTarget", "notSelected"}
ANALYZED = {"noTargetSamples", "missingOnly", "checkOnly", "both"}
MISSING = {"noSamples", "singleView", "cameraSpacing", "colorRejected", "measured"}
CHECKS = {"tooFewVisible", "missingDate", "olderThanSource", "dateWindow", "cameraSpacing",
          "boundedSearch", "notSelected", "downloadOrCamera", "insufficientSamples",
          "uncalibrated", "invalidEvidence", "chromaRange", "untrustedColor", "colorSpread",
          "materialMismatch", "rgbDrift", "tintDrift", "clippedRGB", "confirmed"}


class Trace:
    """Keep preselection geometry in memory only. Actual wall samples take precedence."""

    def __init__(self):
        self.photos = Counter()
        self.candidates = defaultdict(list)
        self.positions = {}
        self.dates = {}

    def visible(self, key, item, xy, walls):
        self.positions[key] = xy
        self.dates[key] = recovery.capture_day(item.get("captured_at"))
        for k in walls:
            self.candidates[k].append(key)

    def shortfall(self, k, wall, selected, analyzed):
        keys = self.candidates[k]
        if len(keys) < 3:
            return "tooFewVisible"
        since = recovery.latest(wall)

        def feasible(group, inventory=False):
            return any(recovery.triples(group, self.positions, self.dates, since, inventory=inventory))

        chosen = set(keys).intersection(selected)
        if feasible(chosen.intersection(analyzed)):
            return "insufficientSamples"
        if feasible(chosen):
            return "downloadOrCamera"
        if feasible(keys, inventory=True):
            return "notSelected"
        reason = recovery.no_triple(keys, self.dates, since)
        # A bounded preselection cannot prove all possible baselines failed.
        if reason == "cameraSpacing" and len(keys) > 16:
            return "boundedSearch"
        return reason


def missing_reason(samples, accepted):
    if accepted:
        return "measured"
    positions = {s["id"]: s["xy"] for s in samples}
    if not positions:
        return "noSamples"
    if len(positions) == 1:
        return "singleView"
    if not any(math.dist(a,b) >= 2 for a,b in combinations(positions.values(), 2)):
        return "cameraSpacing"
    return "colorRejected"


def validate(part, expected, total):
    """Reject incomplete or inconsistent counters on both resume and publication."""
    report = part["report"]
    data = report["diagnostics"]
    photos, missing, checks = (data[k] for k in ("photos", "missing", "checks"))
    for counts, allowed in ((photos, FILTERS | ANALYZED | {"skipped"}), (missing, MISSING)):
        require(counts.keys() <= allowed and all(type(n) is int and n >= 0 for n in counts.values()),
                "Invalid diagnostic counters")
    require(sum(photos.values()) == report["inventory"] == report["search"]["uniqueImages"]
            and photos.get("history", 0) == report["excluded"]
            and photos.get("skipped", 0) == sum(report["skipped"].values())
            and sum(photos.get(k, 0) for k in ANALYZED) == report["analyzed"]
            and report["selected"] == report["analyzed"] + photos.get("skipped", 0),
            "Inconsistent image diagnostics")
    require(sum(missing.values()) == total-len(expected)
            and missing.get("measured", 0) == report["newSegments"]
            and checks.keys() == expected and len(checks) == report["limitedTargets"]
            and set(checks.values()) <= CHECKS
            and {wid for wid, reason in checks.items() if reason == "confirmed"} == part["colorChecks"].keys()
            and len(part["colorChecks"]) == report["confirmedColors"], "Inconsistent wall diagnostics")


def aggregate(reports):
    result = {k:Counter() for k in ("photos", "skipped", "missing", "checks")}
    for report in reports:
        data = report["diagnostics"]
        result["photos"].update(data["photos"])
        result["skipped"].update(report["skipped"])
        result["missing"].update(data["missing"])
        result["checks"].update(data["checks"].values())
    return result
