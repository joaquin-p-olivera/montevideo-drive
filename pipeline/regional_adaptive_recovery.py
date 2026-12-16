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


def triples(keys, positions, dates, since):
    """Bound dense sequences and prefer recent independent locations, before seeing color."""
    ordered = sorted((k for k in keys if dates[k] and dates[k].isoformat() >= since),
                     key=lambda k: (dates[k], tuple(positions[k]), k), reverse=True)
    if len(ordered) > 16:
        ordered = [ordered[round(i*(len(ordered)-1)/15)] for i in range(16)]
    for group in combinations(ordered, 3):
        if (dates[group[0]]-dates[group[-1]]).days <= 90 and all(
                math.dist(positions[a], positions[b]) >= 2 for a,b in combinations(group, 2)):
            yield group


def supplement(images, positions, visible, earliest, chosen, limit):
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
        for group in triples(keys, positions, dates, earliest[k]):
            groups[group].add(k)
    covered = set()
    while len(chosen) < limit:
        for group, walls in groups.items():
            if all(k in chosen for k in group):
                covered.update(walls)
        best = rank = None
        for group, walls in groups.items():
            gain = len(walls-covered)
            cost = len(set(group)-chosen)
            if not gain or len(chosen)+cost > limit:
                continue
            score = (gain/cost, dates[group[-1]], group)
            if rank is None or score > rank:
                rank, best = score, group
        if best is None:
            return
        chosen.update(best)


def receipt(wall, samples):
    """Keep only the measurements needed to reproduce a successful check."""
    usable = {s["id"]: s for s in samples if s["rotation"] and s["date"]}
    positions = {k: s["xy"] for k, s in usable.items()}
    dates = {k: s["date"] for k, s in usable.items()}
    group = next(triples(usable, positions, dates, latest(wall)), None)
    if group is None:
        return None
    rows = []
    for k in group:
        s = usable[k]
        rows.append({"id": k, "captured_at": s["captured_at"], "rotation": True,
                     "xy": [float(a-b) for a,b in zip(s["xy"], positions[group[0]])],
                     "chroma": list(map(float, s["chroma"])),
                     "rel": float(s["rel"]), "samples": int(s["samples"]), "brick": float(s["brick"])})
    return rows if confirms(wall, rows) else None


def confirms(wall, rows):
    if wall["confidence"] != "limited" or wall["frontage"] != "likely-street" or len(rows) != 3:
        return False
    fields = {"id", "xy", "chroma", "captured_at", "rotation", "rel", "brick", "samples"}
    if any(r.keys() != fields for r in rows):
        return False
    positions = {r["id"]: r["xy"] for r in rows}
    dates = {r["id"]: capture_day(r["captured_at"]) for r in rows}
    if (len(positions) != 3 or any(s["imageId"] in positions for s in wall["sources"])
            or not all(r["rotation"] is True and len(r["xy"]) == 2 and len(r["chroma"]) == 3
                       and r["samples"] > 0 and 0 <= r["brick"] <= 1 and r["rel"] > 0 for r in rows)
            or not any(triples(positions, positions, dates, latest(wall)))):
        return False
    # A median can hide one strongly disagreeing vote. Check every pair too.
    if np.ptp([r["chroma"] for r in rows], axis=0).max() > .06:
        return False
    estimate = survey.summarize(rows)
    return bool(estimate and estimate["confidence"] == "higher"
                and estimate["estimatedMaterial"] == wall["estimatedMaterial"]
                and all(max(abs(x-y) for x,y in zip(estimate[key], wall[key], strict=True)) <= .06
                        for key in ("rgb", "tintSRGB")))


def validated_checks(data):
    checks = data.get("colorChecks", {})
    if checks:
        history = set(data.get("revisitHistory", []))
        history.update(k for t in data["tiles"] for k in t.get("analyzedIds", []))
        validate(data["walls"], checks, history)
    return checks


def validate(walls, checks, allowed):
    by_id = {w["wallId"]: w for w in walls}
    for wid, rows in checks.items():
        require(wid in by_id and all(r["id"] in allowed for r in rows)
                and confirms(by_id[wid], rows), "Unsupported color check")
