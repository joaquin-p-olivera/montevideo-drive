"""Bounded complementary camera selection for one sealed architecture job."""
from collections import Counter
from datetime import date, datetime, timezone
import math

import numpy as np

import regional_facade_ai as ai
import regional_facade_ai_rectified as rectified
import regional_mapillary as m
from regional_world import require

MAX_EXTRA = 16
MAX_VIEWS = 5


def scheduled(job):
    dates = {}
    for row in job["walls"]:
        for key, day in row["sources"].items():
            require(dates.setdefault(key, day) == day, "Conflicting source dates")
    return dates


def anchored(day, sources):
    return any(abs((day-date.fromisoformat(stamp)).days) <= 90 for stamp in sources.values())


def search(walls, obstacles, existing, token, stats, targets, budget):
    """Rank unused, visible cameras near the target panels, including across tile borders."""
    edges = [w["endpoints"][::-1] if w["reverseAlong"] else w["endpoints"] for w in walls.values()]
    a, b = np.asarray(edges).transpose(1, 0, 2)
    direction = (b-a)/np.linalg.norm(b-a, axis=1)[:, None]
    segments = (list(walls), a, b, direction[:, [1, 0]] * [1, -1])
    centers = (a+b)/2
    bounds = [*(centers.min(axis=0)-45), *(centers.max(axis=0)+45)]
    try:
        images, saturated = m.inventory(bounds, token)
    except (RuntimeError, ValueError, KeyError):
        stats["inventoryUnavailable"] += 1
        return {}
    stats["saturatedInventories"] += int(saturated)
    positions = {key: m.location(images[key]) for key in existing if key in images}
    options = {}
    for key, item in images.items():
        stamp = item.get("captured_at")
        angle = item.get("computed_compass_angle")
        if (key in existing or not isinstance(stamp, (int, float)) or not 0 < stamp < 4102444800000
                or not isinstance(angle, (int, float)) or not math.isfinite(angle)):
            continue
        xy = m.location(item)
        if xy is None:
            continue
        day = datetime.fromtimestamp(stamp/1000, timezone.utc).date()
        visible = {wid for wid in m.visible_candidates(item, xy, segments, obstacles)
                   if any(abs((day-date.fromisoformat(capture)).days) <= 90
                          and (positions.get(anchor) is None or math.dist(xy, positions[anchor]) >= 2)
                          for anchor, capture in targets[wid].items())}
        if visible:
            options[key] = (day, xy, visible)

    # Spread the budget across walls rather than buying consecutive frames at a stop.
    selected, chosen, counts = {}, [], Counter()
    while len(selected) < budget:
        ranking = []
        for key, (day, xy, visible) in options.items():
            if any(math.dist(xy, other) < 2 for other in chosen):
                continue
            gain = sum(max(0, 4-counts[wid]) for wid in visible)
            if gain:
                ranking.append((gain, day, key))
        if not ranking:
            break
        _, day, key = max(ranking)
        _, xy, visible = options.pop(key)
        selected[key] = day.isoformat()
        chosen.append(xy)
        counts.update(visible)
    return selected


def shared_area(a, b):
    if not ai.independent(a, b):
        return 0.
    shared = a["mask"] & b["mask"]
    overlap = float(shared.mean())
    if overlap < .5 or np.array_equal(a["rgb"][shared], b["rgb"][shared]):
        return 0.
    return overlap


def choose(candidates, anchors):
    """Preserve eligible scheduled views and fill remaining slots with supported pairs."""
    originals = [v for v in candidates if v["id"] in anchors]
    chosen = rectified.choose_views(originals)
    options = []
    for other in candidates:
        if other["id"] in anchors:
            continue
        for original in originals:
            overlap = shared_area(original, other)
            if overlap:
                options.append((-overlap, -math.dist(original["xy"], other["xy"]),
                                original["id"], other["id"], original, other))
    used = {v["id"] for v in chosen}
    for *_, original, other in sorted(options, key=lambda item: item[:4]):
        if other["id"] in used:
            continue
        pair = [v for v in (original, other) if v["id"] not in used]
        if len(chosen)+len(pair) <= MAX_VIEWS:
            chosen.extend(pair)
            used.update(v["id"] for v in pair)
    return chosen
