"""Independent color checks for previously measured street fronts."""
from collections import defaultdict
from datetime import datetime, timezone
from itertools import combinations
import math

import numpy as np

import regional_mapillary as survey
from regional_world import require


def capture_day(stamp):
    if type(stamp) in (float, int) and 0 < stamp < 4102444800000:
        return datetime.fromtimestamp(stamp/1000, timezone.utc).date()
    return None


def latest(wall):
    return max(s["capturedDateUTC"] or "" for s in wall["sources"])


def independent(group, positions, dates):
    return (dates[group[0]]-dates[group[-1]]).days <= 90 and all(
        math.dist(positions[a], positions[b]) >= 2 for a,b in combinations(group, 2))


def triples(keys, positions, dates, since, *, inventory=False):
    """Keep temporal neighbors that uniform thinning can split across years."""
    ordered = sorted((k for k in keys if dates[k] and dates[k].isoformat() >= since),
                     key=lambda k: (dates[k], tuple(positions[k]), k), reverse=True)
    if inventory and len(ordered) > 16:
        # Keep the original spatial spread plus up to 16 recent valid runs.
        # This is linear in the inventory after sorting, not cubic.
        spread = [ordered[round(i*(len(ordered)-1)/15)] for i in range(16)]
        extra = 0
        for group in zip(ordered, ordered[1:], ordered[2:]):
            if independent(group, positions, dates) and not all(k in spread for k in group):
                yield group
                extra += 1
                if extra == 16:
                    break
        ordered = spread
    for group in combinations(ordered, 3):
        if independent(group, positions, dates):
            yield group


def no_triple(keys, dates, since):
    """Describe the first failed time or position test after a triple search."""
    dated = sorted(dates[k] for k in keys if dates[k])
    if len(dated) < 3:
        return "missingDate"
    recent = [d for d in dated if d.isoformat() >= since]
    if len(recent) < 3:
        return "olderThanSource"
    if not any((b-a).days <= 90 for a,b in zip(recent, recent[2:])):
        return "dateWindow"
    return "cameraSpacing"


def supplement(images, positions, visible, earliest, chosen, limit, priority=frozenset()):
    """Add independent views in place. Favor groups shared by multiple walls."""
    if not earliest or len(chosen) == limit:
        return
    options = defaultdict(list)
    for key, walls in visible.items():
        for k in walls & earliest.keys():
            options[k].append(key)
    dates = {key: capture_day(images[key].get("captured_at")) for key in positions}
    groups = defaultdict(set)
    for k, keys in options.items():
        for group in triples(keys, positions, dates, earliest[k], inventory=True):
            groups[group].add(k)
    covered = set()
    while len(chosen) < limit:
        for group, walls in groups.items():
            if all(k in chosen for k in group):
                covered.update(walls)
        best = rank = None
        for group, walls in groups.items():
            uncovered = walls-covered
            gain = len(uncovered)
            cost = len(set(group)-chosen)
            if not gain or len(chosen)+cost > limit:
                continue
            score = (len(uncovered & priority)/cost, gain/cost, dates[group[-1]], group)
            if rank is None or score > rank:
                rank, best = score, group
        if best is None:
            return
        chosen.update(best)


def assess(wall, samples, *, retain_rejected=False):
    """Choose by date and clean sample support before testing color exactly once."""
    measured = {s["id"]: s for s in samples}
    if len(measured) < 3:
        return "insufficientSamples", None
    usable = {k:s for k,s in measured.items() if s["rotation"]}
    if len(usable) < 3:
        return "uncalibrated", None
    positions = {k:s["xy"] for k,s in usable.items()}
    dates = {k:capture_day(s["captured_at"]) for k,s in usable.items()}
    since = latest(wall)

    def rank(group):
        support = [usable[k]["samples"] for k in group]
        return (dates[group[0]], min(support), sum(support), dates[group[-1]], group)

    # At most 48 measured frames. Do not thin these a second time.
    group = max(triples(usable, positions, dates, since), key=rank, default=None)
    if group is None:
        return no_triple(usable, dates, since), None
    rows = []
    for k in group:
        s = usable[k]
        rows.append({"id": k, "captured_at": s["captured_at"], "rotation": True,
                     "xy": [float(a-b) for a,b in zip(s["xy"], positions[group[0]])],
                     "chroma": list(map(float, s["chroma"])),
                     "rel": float(s["rel"]), "samples": int(s["samples"]), "brick": float(s["brick"])})
    reason = verdict(wall, rows)
    return reason, rows if reason == "confirmed" or retain_rejected else None


def receipt(wall, samples):
    return assess(wall, samples)[1]


def verdict(wall, rows):
    if wall["confidence"] != "limited" or wall["frontage"] != "likely-street" or len(rows) != 3:
        return "invalidEvidence"
    fields = {"id", "xy", "chroma", "captured_at", "rotation", "rel", "brick", "samples"}
    if any(r.keys() != fields for r in rows):
        return "invalidEvidence"
    positions = {r["id"]: r["xy"] for r in rows}
    dates = {r["id"]: capture_day(r["captured_at"]) for r in rows}
    if (len(positions) != 3 or any(s["imageId"] in positions for s in wall["sources"])
            or not all(r["rotation"] is True and len(r["xy"]) == 2 and len(r["chroma"]) == 3
                       and r["samples"] > 0 and 0 <= r["brick"] <= 1 and r["rel"] > 0 for r in rows)
            or not any(triples(positions, positions, dates, latest(wall)))):
        return "invalidEvidence"
    # A median can hide one strongly disagreeing vote. Check every pair too.
    if np.ptp([r["chroma"] for r in rows], axis=0).max() > .06:
        return "chromaRange"
    estimate = survey.summarize(rows)
    if not estimate:
        return "untrustedColor"
    if estimate["confidence"] != "higher":
        return "colorSpread"
    if estimate["estimatedMaterial"] != wall["estimatedMaterial"]:
        return "materialMismatch"
    for key, reason in (("rgb", "rgbDrift"), ("tintSRGB", "tintDrift")):
        if max(abs(x-y) for x,y in zip(estimate[key], wall[key], strict=True)) > .06:
            return reason
    if clipping_hides_drift(wall, rows):
        return "clippedRGB"
    return "confirmed"


def clipping_hides_drift(wall, rows):
    # Reproduce survey.summarize before its final [0,1] channel clamp.
    center = np.median([r["chroma"] for r in rows], axis=0)
    exposure = np.clip(.78*np.median([r["rel"] for r in rows]), .22, .93)
    raw = center*exposure
    return bool(np.any((raw > 1) & (raw-np.asarray(wall["rgb"]) > .06)))


def confirms(wall, rows):
    return verdict(wall, rows) == "confirmed"


def validated_checks(data):
    checks = data.get("colorChecks", {})
    if checks:
        history = set(data.get("revisitHistory", []))
        history.update(k for t in data["tiles"] for k in t.get("analyzedIds", []))
        # Prior observations are immutable. Surface any historical clipping
        # separately in the review, never bypass this check for new receipts.
        validate(data["walls"], checks, history, archived=True)
    return checks


def validate(walls, checks, allowed, *, archived=False):
    by_id = {w["wallId"]: w for w in walls}
    for wid, rows in checks.items():
        require(wid in by_id and all(r["id"] in allowed for r in rows), "Unsupported color check")
        reason = verdict(by_id[wid], rows)
        require(reason == "confirmed" or (archived and reason == "clippedRGB"), "Unsupported color check")
