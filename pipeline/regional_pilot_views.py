"""Choose diverse street cameras near crossing and signal evidence."""
import gzip
import json
import math
from pathlib import Path

import regional_mapillary as survey
from regional_world import digest, encoded, require


def anchors(tile, crossings):
    points = [tuple((x+y)/2 for x, y in zip(c["pathXY"][0], c["pathXY"][-1])) for c in crossings]
    with gzip.open(Path(__file__).parent/"reference/road-review.json.gz") as f:
        review = json.load(f)
    require(review["kind"] == "regional-road-review" and review["crs"] == "EPSG:5382"
            and review["revision"] == digest(encoded({k: v for k, v in review.items() if k != "revision"})),
            "Invalid road review")
    for entry in review["tiles"]:
        if entry["id"] == tile["id"]:
            require(entry["origin"] == tile["origin"][:2], "Different street frames")
            points.extend(tuple(c["worldXY"]) for c in entry["controls"]
                          if c["kind"] in ("traffic_signals", "crossing"))
    return sorted(set(points)), review["revision"], review["attribution"]


def select(images, bounds, targets, limit):
    """Prefer new visible anchors and separation before using recency as a tie break."""
    w, s, e, n = bounds
    options = {}
    for key, item in images.items():
        xy = survey.location(item)
        heading = item.get("computed_compass_angle")
        if (item.get("is_pano") or xy is None or not (w <= xy[0] < e and s <= xy[1] < n)
                or not isinstance(heading, (int, float)) or not math.isfinite(heading)):
            continue
        angle = math.radians(heading)
        seen = set()
        for x, y in targets:
            distance = math.dist(xy, (x, y))
            ahead = (x-xy[0])*math.sin(angle)+(y-xy[1])*math.cos(angle)
            if 7 <= distance <= 35 and ahead > .91*distance:
                seen.add((x, y))
        options[key] = xy, seen

    chosen, covered, locations = [], set(), []
    while options and len(chosen) < limit:
        def score(key):
            xy, seen = options[key]
            distance = min((math.dist(xy, p) for p in locations), default=256)
            return (distance >= 30, bool(seen-covered), min(distance, 120), bool(seen),
                    images[key].get("captured_at") or 0, key)

        key = max(options, key=score)
        xy, seen = options.pop(key)
        if all(math.dist(xy, p) >= 3 for p in locations):
            chosen.append(images[key])
            covered.update(seen)
            locations.append(xy)
    return chosen


def overlapping(images, bounds, targets, limit):
    """Distribute primary views and look for displaced cameras aimed at the same street."""
    primary = select(images, bounds, targets, max(1, math.ceil(limit/3)))
    selected = {str(item["id"]): item for item in primary}
    options = select(images, bounds, targets, min(120, len(images)))
    for _ in range(2):
        for item in primary:
            if len(selected) >= limit:
                break
            x, y = survey.location(item)
            angle = math.radians(item["computed_compass_angle"])
            ahead = (x+18*math.sin(angle), y+18*math.cos(angle))
            choices = []
            for other in options:
                key = str(other["id"])
                if key in selected:
                    continue
                a, b = survey.location(other)
                baseline = math.dist((x, y), (a, b))
                distance = math.dist(ahead, (a, b))
                heading = math.radians(other["computed_compass_angle"])
                dot = (ahead[0]-a)*math.sin(heading)+(ahead[1]-b)*math.cos(heading)
                if 4 <= baseline <= 22 and 8 <= distance <= 35 and dot > .86*distance:
                    same_trip = abs((other.get("captured_at") or 0)-(item.get("captured_at") or 0)) < 120000
                    choices.append((same_trip, dot/distance-abs(baseline-9)/80, key))
            if choices:
                key = max(choices)[2]
                selected[key] = images[key]
    for item in options:
        if len(selected) < limit:
            selected[str(item["id"])] = item
    return list(selected.values())
