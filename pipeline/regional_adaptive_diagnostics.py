"""Account for unique inventory images per sector and each attempted street wall."""
from collections import Counter, defaultdict
from itertools import combinations
import math

import regional_adaptive_exchange as exchange
import regional_adaptive_selection as selection
import regional_adaptive_photometry as photometry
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
        self.priority = {}
        self.allocation = {}
        self.candidates = defaultdict(list)
        self.positions = {}
        self.dates = {}

    def visible(self, key, item, xy, walls):
        self.positions[key] = xy
        self.dates[key] = recovery.capture_day(item.get("captured_at"))
        for k in walls:
            self.candidates[k].append(key)

    def coverage(self, earliest, walls, selected=None, *, inventory=False):
        """Estimate complete triples, including views acquired for other walls."""
        chosen = set(selected) if selected is not None else None

        def covered(k):
            keys = self.candidates[k]
            if chosen is not None:
                keys = chosen.intersection(keys)
            return any(recovery.triples(keys, self.positions, self.dates, earliest[k], inventory=inventory))

        return {k for k in walls if covered(k)}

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


def validate(part, expected, total, policy=None, limit=48):
    """Reject incomplete or inconsistent counters on both resume and publication."""
    report = part["report"]
    # Allocation and preflight describe the initial selection only.
    initial = dict(report, selected=report["selected"] - len(part.get("partners", {}).get("frames", {})))
    data = report["diagnostics"]
    photos, missing, checks = (data[k] for k in ("photos", "missing", "checks"))
    photometry.validate(data.get("photometry"), report["analyzed"])
    priority = (policy or {}).get("priority", [])
    rescue = bool((policy or {}).get("recovery") and (policy or {}).get("preflight"))
    require(("rescue" in data) == rescue, "Missing or unexpected recovery diagnostics")
    if rescue:
        stats = data["rescue"]
        ids = stats["analyzedIds"]
        require(stats.keys() == {"tested", "extraPairs", "selected", "analyzedIds"}
                and all(type(stats[k]) is int for k in ("tested", "extraPairs", "selected"))
                and 0 <= stats["tested"] <= selection.MAX_PREVIEWS
                and 0 <= stats["extraPairs"] <= min(initial["pairedTargets"], total-len(expected), stats["tested"]//2)
                and 0 <= len(ids) <= stats["selected"] <= min(2*stats["extraPairs"], initial["selected"], limit)
                and bool(stats["extraPairs"]) == bool(stats["selected"])
                and ids == sorted(set(ids)) and set(ids) <= part["comparison"]["frames"].keys()
                and set(ids).isdisjoint(data["preflight"]["analyzedIds"])
                and stats["selected"]-len(ids) <= photos.get("skipped", 0),
                "Invalid recovery preview diagnostics")
    require(("preflight" in data) == bool((policy or {}).get("preflight")), "Missing or unexpected preflight")
    if "preflight" in data:
        selection.validate(initial, limit, recovery=rescue)
    require(("priority" in data) == bool(priority), "Missing or unexpected priority diagnostics")
    require(("allocation" in data) == bool(priority), "Missing or unexpected allocation diagnostics")
    if priority:
        stats = data["priority"]
        # A notSelected check had a bounded candidate but no selected triple.
        missed = sum(checks.get(wid) == "notSelected" for wid in priority)
        require(set(priority) <= expected and stats.get("expedite") is policy["expedite"]
                and all(type(stats.get(k)) is int for k in ("available", "baseline", "selected"))
                and 0 <= stats["baseline"] <= stats["selected"] <= stats["available"] <= len(priority)
                and stats["selected"] + missed <= stats["available"]
                and (initial["selected"] >= 3 or not stats["selected"]), "Invalid priority diagnostics")
        exchange.validate(initial, total-len(expected), len(priority), limit)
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


def aggregate(reports, policies=None):
    result = {k:Counter() for k in ("photos", "skipped", "missing", "checks", "photometry")}
    for report in reports:
        data = report["diagnostics"]
        if "preflight" in data:
            counts = {k: v for k, v in data["preflight"].items() if k != "analyzedIds"}
            result.setdefault("preflight", Counter()).update(counts)
        if "rescue" in data:
            stats = data["rescue"]
            result.setdefault("rescue", Counter()).update(dict(
                tested=stats["tested"], extraPairs=stats["extraPairs"], selected=stats["selected"],
                analyzed=len(stats["analyzedIds"])))
        if "priority" in data:
            exchange.summarize(result.setdefault("allocation", {}), data["allocation"])
            priority = policies[report["tile"]]["priority"]
            totals = result.setdefault("priority", Counter())
            totals.update({k:data["priority"][k] for k in ("available", "baseline", "selected")})
            totals["planned"] += len(priority)
            totals["confirmed"] += sum(data["checks"][wid] == "confirmed" for wid in priority)
        result["photometry"].update(data["photometry"])
        result["photos"].update(data["photos"])
        result["skipped"].update(report["skipped"])
        result["missing"].update(data["missing"])
        result["checks"].update(data["checks"].values())
    return result
