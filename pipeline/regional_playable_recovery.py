"""Redistribute a fixed street budget and compare color estimates on identical views."""
from collections import Counter, defaultdict
from heapq import heapify, heappop, heappush

import regional_adaptive_photometry as photometry
import regional_adaptive_recovery as color
from regional_adaptive_visibility import Obstacles
from regional_playable_adaptive import FollowUp, pending
from regional_reconstruction_package import verified
from regional_world import digest, encoded, require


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
    require("policy" in prior["job"] and prior["revision"] == history["revision"],
            "Recovery requires the survey behind this street plan")
    deferred = {}
    for key, owners in wanted.items():
        pin = prior["sectors"][key]
        part = (prior["parts"][key] if "parts" in prior else verified(folder/"sectors"/(key+".json"), pin))
        reasons = part["stats"]["reasons"]
        require(part["sector"] == key and part["job"] == prior["job"] and owners.keys() <= reasons.keys(),
                "Mismatched recovery targets")
        deferred[key] = [wid for wid in owners if reasons[wid] == "notSelected"]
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

    def assess(self, observations, selected, analyzed):
        # Freeze the baseline triple before inspecting either color verdict.
        originals = {k: observations.get(k, []) for k in self.checks}
        super().assess(observations, selected, analyzed)
        self.comparisons = {}
        for k, wall in self.checks.items():
            wid = wall["wallId"]
            baseline, raw = color.assess(wall, originals[k], retain_rejected=True)
            if not raw:
                continue
            ids = {r["id"] for r in raw}
            matched = [s for s in self.normalized[k] if s["id"] in ids]
            corrected, receipt = color.assess(wall, matched, retain_rejected=True)
            self.comparisons[wid] = dict(original=raw, normalized=receipt, before=baseline, after=corrected)
            if corrected == "confirmed" and baseline in ("chromaRange", "colorSpread"):
                self.receipts[wid] = receipt
                self.reasons[wid] = "confirmed"

    def report(self, observations, walls):
        return dict(super().report(observations, walls), photometry=dict(self.counts), comparisons=self.comparisons)


def validate(stats, owners, history, allocation):
    prior = pending(history, stats["tile"])
    photometry.validate(stats["photometry"], stats["analyzed"] if prior else 0)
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
        if before in ("chromaRange", "colorSpread") and after == "confirmed":
            expected = normalized
        require(stats["checks"].get(wid) == expected and stats["reasons"][wid] ==
                ("confirmed" if expected else before), "Wrong recovery decision")


def summary(parts, allocation):
    reasons, comparisons = Counter(), Counter()
    for key, part in parts.items():
        stats = part["stats"]
        reasons.update(stats["reasons"][wid] for wid in allocation[key]["deferred"])
        comparisons.update(pair["before"]+"->"+pair["after"] for pair in stats["comparisons"].values())
    return dict(deferred=sum(reasons.values()), recovered=reasons["measured"], outcomes=dict(reasons),
                comparisons=dict(comparisons), budget=sum(v["limit"] for v in allocation.values()))
