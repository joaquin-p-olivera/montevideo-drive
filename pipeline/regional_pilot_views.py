"""Choose diverse street cameras near crossing and signal evidence."""
import gzip
import json
import logging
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


def frontage(images, bounds, targets, walls, limit):
    """Trade at most a quarter of the original budget for additional facade pairs."""
    import numpy as np
    initial = overlapping(images, bounds, targets, limit)
    pool = select(images, bounds, targets, min(120, len(images)))
    starts = [w for w in walls if w["appearanceSource"] == "procedural"]
    if not starts or len(initial) < 4:
        return initial, dict(swaps=0)
    centers, normals = [], []
    for wall in starts:
        base, right = [np.asarray(wall[k])[[0, 2]]*[1, -1] for k in ("baseLocal", "right")]
        centers.append(bounds[:2]+base+right*wall["sizeM"][0]/2)
        normals.append([right[1], -right[0]])
    visible, xy = {}, {}
    for item in initial+pool:
        key = str(item["id"])
        xy[key] = survey.location(item)
        delta = np.subtract(centers, xy[key])
        d = np.linalg.norm(delta, axis=1)
        angle = math.radians(item["computed_compass_angle"])
        forward = delta @ [math.sin(angle), math.cos(angle)]
        visible[key] = set(np.flatnonzero((d >= 4) & (d < 32) & (forward > .89*d)
                                         & ((-delta*np.asarray(normals)).sum(axis=1) > .42*d)))
    keys = [str(item["id"]) for item in initial]

    def pairs(subset):
        seen, repeated = set(), set()
        for key in subset:
            repeated.update(seen & visible[key])
            seen.update(visible[key])
        return repeated, seen

    original = len(pairs(keys)[0])
    swaps = 0
    # Keep primary cameras and at least the first complementary pass.
    for _ in range(limit//4):
        current = len(pairs(keys)[0])
        best = None
        for i in range(min(len(keys), 2*math.ceil(limit/3)), len(keys)):
            kept = keys[:i]+keys[i+1:]
            repeated, seen = pairs(kept)
            for key in sorted(visible.keys()-set(keys)):
                score = len(repeated | (seen & visible[key]))
                if score > current and (best is None or score > best[0]) and all(
                        math.dist(xy[key], xy[k]) >= 3 for k in kept):
                    best = score, i, key
        if best is None:
            break
        keys[best[1]] = best[2]
        swaps += 1
    return [images[k] for k in keys], dict(swaps=swaps, estimatedPairsBefore=original,
                                           estimatedPairsAfter=len(pairs(keys)[0]))


def border_views(bounds, targets, limit, token, terrain):
    """Borrow cameras, never ownership. Require a central ray into the target."""
    from shapely.geometry import LineString, box
    w, s, e, n = bounds
    margin = 32
    outer = (w-margin, s-margin, e+margin, n+margin)
    images, truncated = survey.inventory(outer, token)
    target = box(w+1, s+1, e-1, n-1)
    candidates = {}
    for key, camera in images.items():
        xy = survey.location(camera)
        angle = camera.get("computed_compass_angle")
        if (not xy or w <= xy[0] < e and s <= xy[1] < n or camera.get("is_pano")
                or not isinstance(angle, (int, float)) or not math.isfinite(angle)
                or not math.isfinite(terrain.at(*xy))):
            continue
        a = math.radians(angle)
        ray = LineString([(xy[0]+d*math.sin(a), xy[1]+d*math.cos(a)) for d in (4, 40)])
        if target.intersection(ray).length >= 6:
            candidates[key] = camera
    return overlapping(candidates, outer, targets, limit), truncated


def revisit(images, selected, bounds, origin, limit, previous, review, token):
    """Retain available evidence and seek fresh cross-angle views of failed street edits."""
    frames = {f["imageId"]: f for f in previous["frames"]}
    needed = {s.split("/")[0] for track in previous["location"]["landmarks"]
              if track["refinement"]["stable"] for s in track["support"]}
    for edit in review["decisions"]:
        if edit["decision"] == "accepted" and edit["kind"] == "facade":
            needed.update([edit["fitImage"], *edit["validationImages"]])
    require(needed <= frames.keys() and len(needed) <= limit, "Insufficient revisit budget")
    w, s, e, n = bounds
    chosen = {}

    def eligible(item):
        xy = survey.location(item)
        angle = item.get("computed_compass_angle")
        return (xy and w <= xy[0] < e and s <= xy[1] < n and not item.get("is_pano")
                and isinstance(angle, (float, int)) and math.isfinite(angle))

    for key in sorted(needed):
        item = images.get(key)
        if item is None:
            # A capped inventory can omit a previous camera. Refresh metadata
            # instead of assigning its old position to a newly fetched image.
            try:
                item = survey.fetch(survey.GRAPH+key+"?fields="+survey.FIELDS, token)
            except RuntimeError:
                continue
        if str(item.get("id")) == key and eligible(item):
            chosen[key] = item
    retained = len(chosen)
    for edit in review["decisions"]:
        if (edit["kind"] == "facade" or edit["decision"] == "accepted"
                or len(chosen) >= min(limit, retained+limit//4)):
            continue
        x, y = edit["position"][:2]
        bearings = []
        for obs in edit["support"]:
            pose = frames[obs.split("/")[0]]["pose"]["position"]
            bearings.append(math.atan2(x-origin[0]-pose[0], y-origin[1]-pose[1]))
        options = []
        for key, item in images.items():
            if key in frames or key in chosen or not eligible(item):
                continue
            xy = survey.location(item)
            distance = math.dist(xy, (x, y))
            if not 7 <= distance <= 32 or any(math.dist(xy, survey.location(c)) < 3 for c in chosen.values()):
                continue
            heading = math.radians(item["computed_compass_angle"])
            bearing = math.atan2(x-xy[0], y-xy[1])
            separation = min(abs(math.sin(bearing-b)) for b in bearings)
            aim = math.cos(heading-bearing)
            if aim > .92 and separation >= .15:
                options.append((separation+aim-abs(distance-17)/60, key))
        if options:
            key = max(options)[1]
            chosen[key] = images[key]
    stats = dict(retained=retained, missing=len(needed)-retained, complementary=len(chosen)-retained)
    for item in selected:
        if len(chosen) == limit:
            break
        if all(math.dist(survey.location(item), survey.location(c)) >= 3 for c in chosen.values()):
            chosen[str(item["id"])] = item
    return list(chosen.values()), stats


def alternate_views(bounds, targets, limit, token, terrain):
    """Last resort: one inward crop per panorama, or an oblique perspective view."""
    from shapely.geometry import LineString, box
    w, s, e, n = bounds
    outer = (w-45, s-45, e+45, n+45)
    images, truncated = survey.inventory(outer, token)
    interior = box(w+1, s+1, e-1, n-1)
    options = {}
    for key, item in images.items():
        xy = survey.location(item)
        if xy is None or not math.isfinite(terrain.at(*xy)):
            continue
        x, y = xy
        if item.get("is_pano"):
            # Prefer an actual anchor when visible, otherwise aim into the owner.
            local = [p for p in targets if 8 <= math.dist(p, xy) <= 32 and w < p[0] < e and s < p[1] < n]
            a, b = min(local, key=lambda p: math.dist(p, xy), default=((w+e)/2, (s+n)/2))
            heading = math.degrees(math.atan2(a-x, b-y))
            offsets = [0]
        else:
            heading = item.get("computed_compass_angle")
            if not isinstance(heading, (int, float)) or not math.isfinite(heading):
                continue
            offsets = [0, -15, 15, -26, 26]
        for offset in offsets:
            angle = math.radians(heading+offset)
            ray = LineString([(x+d*math.sin(angle), y+d*math.cos(angle)) for d in (4, 52)])
            if interior.intersection(ray).length >= 6:
                options[key] = dict(item, is_pano=False, computed_compass_angle=heading)
                break
    chosen = overlapping(options, outer, targets, limit)
    # Restore the acquisition type before download. The selector sees only
    # the intended pinhole direction, never multiple views of one capture.
    selected = [dict(item, is_pano=bool(images[str(item["id"])].get("is_pano"))) for item in chosen]
    logging.info("Alternate inventory: %d images, %d feasible views, %d selected",
                 len(images), len(options), len(selected))
    return selected, truncated
