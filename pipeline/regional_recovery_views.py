"""Target unsampled facades with bounded viewpoint searches and independent backup views."""
from collections import Counter, defaultdict
import math

import regional_mapillary as survey
import regional_revisit_views as views


def windows(targets, bounds, limit=4):
    """Look in front of clusters of residual walls when area inventories saturate."""
    _, a, b, normals = targets
    cells = Counter((math.floor(x/32), math.floor(y/32)) for x, y in (a+b)/2 + 16*normals)
    west, south, east, north = bounds
    for i, j in sorted(cells, key=lambda c: (-cells[c], c))[:limit]:
        box = max(west, 32*i-12), max(south, 32*j-12), min(east, 32*i+44), min(north, 32*j+44)
        if box[0] < box[2] and box[1] < box[3]:
            yield box


def diversify(keys, positions, visible, limit):
    """Keep every selected pair. Spend spare slots on distinct third viewpoints."""
    chosen = set(keys)
    support = defaultdict(list)
    for key in sorted(chosen):
        for wall in visible[key]:
            support[wall].append(positions[key])
    while len(chosen) < limit:
        best = None
        for key in visible.keys()-chosen:
            gains = []
            for wall in sorted(visible[key]):
                points = support[wall]
                if not 1 <= len(points) <= 2:
                    continue
                separation = min(math.dist(positions[key], p) for p in points)
                if separation >= 2:
                    gains.append(min(12., separation))
            if gains:
                score = len(gains), sum(gains), key
                if best is None or score > best:
                    best = score
        if best is None:
            break
        key = best[-1]
        chosen.add(key)
        for wall in visible[key]:
            support[wall].append(positions[key])
    return sorted(chosen)


class RecoveryPass:
    """Adapter for the existing two-position measurement and consensus pipeline."""
    deferred = None
    walls = {}

    def __init__(self, refine):
        self.search = {"subdivisions": int(refine)}
        self.windows = []

    def select(self, bounds, token, excluded, nearby, focus, obstacles, limit, active):
        self.active = active
        images, truncated = views.inventory(bounds, token, self.search["subdivisions"])
        if truncated:
            self.windows = list(windows(focus, bounds))
            for window in self.windows:
                extra, _ = survey.inventory(window, token)
                images.update(extra)
        visible = {}
        baseline, _ = views.select(images, excluded, nearby, focus, obstacles, limit,
                                   retry=True, prefer_support=True, missing_views=visible)
        positions = {k: survey.location(images[k]) for k in visible}
        pairs = views.pair_options(positions, visible)
        self.possible = set().union(*pairs.values())
        keys = diversify(baseline, positions, visible, limit)
        self.extra = len(keys)-len(baseline)
        # A single unsupported frame can displace a full pair on a tight budget.
        # Compare full allocations using the same inventory before downloading.
        def covered(group):
            return set().union(*views.pair_options(positions, {k: visible[k] for k in group}).values())

        before = covered(keys)
        if pairs and len(before) < len(self.possible):
            support = views.pair_support(positions, images, pairs, focus, visible)
            candidate, _ = views.choose_pairs(positions, pairs, len(keys), support=support)
            alternative = diversify(candidate, positions, visible, len(keys))
            if len(covered(alternative)) > len(before):
                keys = alternative
                self.extra = len(keys)-len(candidate)
        self.baseline_pairs = len(before)
        selected = {k: visible[k] for k in keys}
        self.paired = set().union(*views.pair_options(positions, selected).values())
        return images, truncated, keys, len(self.paired)

    def assess(self, observations, keys, analyzed):
        self.samples = {k: len({v["id"] for v in records}) for k, records in observations.items()}

    def report(self, observations, walls):
        accepted = {w["wallId"] for w in walls}
        reasons = {}
        for k, wid in self.active.items():
            count = self.samples.get(k, 0)
            if wid in accepted:
                continue
            if count >= 2:
                reason = "failed-consensus"
            elif count:
                reason = "single-sample"
            elif k not in self.possible:
                reason = "no-fresh-pair"
            elif k not in self.paired:
                reason = "pair-outside-budget"
            else:
                reason = "no-usable-sample"
            reasons[wid] = reason
        return dict(recoveryViews=dict(extraWindows=len(self.windows), backupFrames=self.extra,
                                       baselinePairs=self.baseline_pairs, selectedPairs=len(self.paired),
                                       pending=reasons, counts=dict(Counter(reasons.values()))))
