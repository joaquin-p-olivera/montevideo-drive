"""Bounded follow-up searches and auditable decisions for the playable street plan."""
from collections import Counter, defaultdict

import regional_adaptive_diagnostics as diagnostics
import regional_adaptive_gaps as gaps
import regional_adaptive_recovery as recovery
from regional_mapillary import INVERSE
from regional_pbr import EXCLUDED
from regional_world import require


POLICY = dict(version=1, pages=24, depth=4)
GAPS = {"emptyInventory", "noVisibleView", "noPair", "tooFewVisible", "olderThanSource",
        "dateWindow", "missingDate", "cameraSpacing"}
DEFER = {"notSelected", "downloadOrCamera", "boundedSearch"}


def pending(history, key):
    return {w["wallId"]: w for w in history.get("walls", {}).get(key, [])
            if w["confidence"] == "limited" and w["wallId"] not in history.get("checks", {})}


def action(reason, search):
    if reason in GAPS:
        if search["unresolved"] or search["partialScope"]:
            return "continueSearch"
        return "complementary"
    if reason in DEFER:
        return "retry"
    if reason in ("measured", "confirmed"):
        return "accepted"
    return "review"


class FollowUp:
    """Share one photo budget between new pairs and independent color triples."""

    def __init__(self, history, key):
        self.walls = pending(history, key)
        self.windows = history.get("frontiers", {}).get(key)
        self.trace = diagnostics.Trace()

    def select(self, bounds, token, excluded, nearby, focus, obstacles, limit, labels):
        from regional_adaptive_views import inventory
        from regional_revisit_views import select

        images, search = inventory(bounds, token, POLICY["pages"], POLICY["depth"], self.windows)
        self.search = dict(search, partialScope=bool(self.windows))
        self.labels = labels
        self.checks = {k: self.walls[w] for k, w in labels.items() if w in self.walls}

        def inspect(allocation, visible, pairs, earliest, trace):
            self.visible = {k for hits in visible.values() for k in hits}
            self.available = {k for hits in pairs.values() for k in hits}
            self.selected = {k for pair, hits in pairs.items() if set(pair) <= set(allocation[0]) for k in hits}
            return allocation

        keys, count = select(images, excluded, nearby, focus, obstacles, limit, checks=self.checks,
                             prefer_support=True, trace=self.trace, preflight=inspect)
        return images, bool(search["unresolved"]), keys, count

    def assess(self, observations, selected, analyzed):
        self.receipts, self.reasons = {}, {}
        for k, wall in self.checks.items():
            reason, receipt = recovery.assess(wall, observations.pop(k, []))
            if reason == "insufficientSamples":
                reason = self.trace.shortfall(k, wall, selected, analyzed)
            if receipt:
                self.receipts[self.labels[k]] = receipt
            self.reasons[self.labels[k]] = reason

    def report(self, observations, walls):
        accepted = {w["wallId"] for w in walls if w["frontage"] == "likely-street" and w["wallId"] not in EXCLUDED}
        for k, wid in self.labels.items():
            if k in self.checks:
                continue
            if wid in accepted:
                reason = "measured"
            elif k in self.selected:
                reason = diagnostics.missing_reason(observations.get(k, []), False)
            elif k in self.available:
                reason = "notSelected"
            elif k in self.visible:
                reason = "noPair"
            else:
                reason = "noVisibleView" if self.search["uniqueImages"] else "emptyInventory"
            self.reasons[wid] = reason
        return dict(search=self.search, checks=self.receipts, reasons=self.reasons)


def validate(stats, owners, history, walls):
    search = stats["search"]
    require(0 < search["pages"] <= POLICY["pages"] and search["maxDepth"] <= POLICY["depth"]
            and stats["inventory"] == search["uniqueImages"] and stats["truncated"] == bool(search["unresolved"])
            and search["partialScope"] == bool(history.get("frontiers", {}).get(stats["tile"])),
            "Invalid adaptive search")
    gaps.validate_paths(search["frontier"], search["unresolved"], POLICY["depth"])
    prior = pending(history, stats["tile"])
    checks, reasons = stats["checks"], stats["reasons"]
    accepted = {w["wallId"] for w in walls if w["frontage"] == "likely-street" and w["wallId"] not in EXCLUDED}
    require(not prior.keys() & owners.keys() and reasons.keys() == prior.keys() | owners.keys()
            and {w for w, r in reasons.items() if r == "confirmed"} == checks.keys()
            and {w for w, r in reasons.items() if r == "measured"} == accepted
            and all(reasons[w] in diagnostics.CHECKS for w in prior)
            and all(reasons[w] in diagnostics.MISSING | {"emptyInventory", "noVisibleView", "noPair", "notSelected"}
                    for w in owners), "Invalid street diagnostics")
    recovery.validate(prior.values(), checks, set(stats["analyzedIds"]))


def review(parts, tiles):
    counts, decisions, zones = Counter(), Counter(), []
    for key, part in sorted(parts.items()):
        stats = part["stats"]
        search = stats["search"]
        counts.update(pages=search["pages"], subdivisions=search["subdivisions"],
                      truncated=int(stats["truncated"]), checks=len(stats["checks"]))
        gaps_by_reason = defaultdict(list)
        for wid, reason in stats["reasons"].items():
            decision = action(reason, search)
            decisions[decision] += 1
            if decision == "complementary":
                gaps_by_reason[reason].append(wid)
        if gaps_by_reason:
            zones.append(dict(sector=key, bboxWGS84=list(INVERSE.transform_bounds(*tiles[key]["bounds"])),
                              walls={k: sorted(v) for k, v in gaps_by_reason.items()}))
    return dict(totals=dict(counts, decisions=dict(decisions), complementarySectors=len(zones)), zones=zones)
