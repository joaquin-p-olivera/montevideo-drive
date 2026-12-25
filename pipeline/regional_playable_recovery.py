"""Redistribute a fixed street budget and compare color estimates on identical views."""
from collections import Counter, defaultdict
from heapq import heapify, heappop, heappush

import regional_adaptive_photometry as photometry
import regional_adaptive_recovery as color
from regional_adaptive_visibility import Obstacles
from regional_playable_adaptive import FollowUp, pending
from regional_reconstruction_package import verified
from regional_world import digest, encoded, require


CORRECTABLE = {"chromaRange", "colorSpread"}


def allocate(deferred, history, limit):
    """Guarantee a pair, reserve triples when possible, then favor underserved owners."""
    require(2 <= limit <= 16, "Invalid mean photo budget")
    cap = min(16, limit*2)
    checks = {k: len(pending(history, k)) for k in deferred}
    limits = {k: 3 if checks[k] and limit >= 3 else 2 for k in deferred}

    def rank(k):
        demand = 1 + len(deferred[k]) + 2*checks[k]
        return -demand/(limits[k]-1)**2, k

    queue = [rank(k) for k in limits]
    heapify(queue)
    for _ in range(limit*len(limits)-sum(limits.values())):
        _, key = heappop(queue)
        limits[key] += 1
        if limits[key] < cap:
            heappush(queue, rank(key))
    return {k: dict(limit=limits[k], deferred=sorted(ids)) for k, ids in deferred.items()}


def schedule(folder, prior, wanted, history, limit):
    require("policy" in prior["job"] and prior["revision"] == history.get("revision")
            and wanted.keys() <= prior["sectors"].keys(),
            "Recovery requires the survey behind this street plan")
    deferred = {}
    for key, owners in wanted.items():
        pin = prior["sectors"][key]
        part = (prior["parts"][key] if "parts" in prior else verified(folder/"sectors"/(key+".json"), pin))
        reasons = part["stats"]["reasons"]
        require(part["sector"] == key and part["job"] == prior["job"] and owners.keys() <= reasons.keys(),
                "Mismatched recovery targets")
        targets = {wid for wid in owners if reasons[wid] == "notSelected"}
        # A partial inventory cannot invalidate a pair seen outside its scope.
        search = part["stats"].get("search", {})
        if search.get("partialScope") or search.get("unresolved"):
            backlog = prior.get("allocation", {}).get(key, {}).get("deferred", [])
            targets.update(wid for wid in backlog if wid in owners and
                           reasons[wid] in ("noPair", "noVisibleView", "emptyInventory"))
        deferred[key] = targets
    return allocate(deferred, history, limit)


def validate_schedule(report):
    job = report["job"]
    plan = report["allocation"]
    require(set(plan) == report["sectors"].keys() and digest(encoded(plan)) == job["allocation"]
            and plan == allocate({k: set(v["deferred"]) for k, v in plan.items()}, report["history"], job["limit"]),
            "Invalid recovery allocation")


class Recovery(FollowUp):
    def __init__(self, history, key, allocation):
        super().__init__(history, key)
        self.deferred = set(allocation["deferred"])
        self.comparisons = {}
        self.normalized = defaultdict(list)
        self.counts = Counter()
        # The street integration contains building volumes but no measured prop heights.
        self.obstacles = Obstacles([])

    def sample(self, cam, image, scene, meta):
        if not self.checks:
            return
        for k, chroma, rel, samples, brick in photometry.measure(cam, image, scene, self.obstacles, self.counts):
            if k in self.checks:
                self.normalized[k].append(dict(id=str(meta["id"]), xy=cam.c[:2], chroma=chroma,
                    rel=rel, samples=samples, brick=brick, captured_at=meta.get("captured_at"),
                    rotation=bool(meta.get("computed_rotation"))))

    def compare(self, k, wall, views):
        # Freeze the baseline triple before inspecting either color verdict.
        baseline, raw = color.assess(wall, views, retain_rejected=True)
        if not raw:
            return baseline, None
        ids = {r["id"] for r in raw}
        matched = [s for s in self.normalized[k] if s["id"] in ids]
        corrected, receipt = color.assess(wall, matched, retain_rejected=True)
        self.comparisons[wall["wallId"]] = dict(original=raw, normalized=receipt, before=baseline, after=corrected)
        if corrected == "confirmed" and baseline in CORRECTABLE:
            return corrected, receipt
        return baseline, raw if baseline == "confirmed" else None

    def report(self, observations, walls):
        return dict(super().report(observations, walls), photometry=dict(self.counts), comparisons=self.comparisons)


def validate(stats, owners, history, allocation):
    prior = pending(history, stats["tile"])
    photometry.validate(stats["photometry"], stats["analyzed"] if prior else 0)
    search = stats.get("search", {})
    expected_parent = bool(search.get("partialScope") and allocation["deferred"])
    require((1 <= search["parentPages"] <= 15) if expected_parent else "parentPages" not in search,
            "Invalid recovery parent search")
    require(set(allocation["deferred"]) <= owners.keys() and stats["comparisons"].keys() <= prior.keys()
            and stats["checks"].keys() <= stats["comparisons"].keys(), "Invalid recovery evidence")
    for wid, pair in stats["comparisons"].items():
        raw, normalized = pair["original"], pair["normalized"]
        before = color.verdict(prior[wid], raw)
        after = color.verdict(prior[wid], normalized) if normalized else "insufficientSamples"
        require(before != "invalidEvidence" and after != "invalidEvidence"
                and {r["id"] for r in raw} <= set(stats["analyzedIds"])
                and before == pair["before"] and after == pair["after"], "Invalid comparison verdict")
        if normalized:
            require([(r["id"], r["xy"], r["captured_at"]) for r in raw] ==
                    [(r["id"], r["xy"], r["captured_at"]) for r in normalized], "Different comparison cameras")
        expected = raw if before == "confirmed" else None
        if before in CORRECTABLE and after == "confirmed":
            expected = normalized
        require(stats["checks"].get(wid) == expected and stats["reasons"][wid] ==
                ("confirmed" if expected else before), "Wrong recovery decision")


def summary(records, allocation):
    reasons, comparisons = Counter(), Counter()
    for key, stats in records.items():
        reasons.update(stats["reasons"][wid] for wid in allocation[key]["deferred"])
        comparisons.update(pair["before"]+"->"+pair["after"] for pair in stats["comparisons"].values())
    return dict(deferred=sum(reasons.values()), recovered=reasons["measured"], outcomes=dict(reasons),
                comparisons=dict(comparisons), budget=sum(v["limit"] for v in allocation.values()))
