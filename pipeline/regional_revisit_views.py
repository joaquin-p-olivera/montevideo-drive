"""Pick new pairs of camera positions only for unmeasured street fronts."""
from collections import Counter, defaultdict
import math

import numpy as np
from shapely import box

from regional_adaptive_recovery import latest, supplement
import regional_mapillary as survey
from regional_world import require
import world_grid


def inventory(bounds, token, refine):
    if not refine:
        return survey.inventory(bounds, token)
    # Subdivide a previously saturated owner one more level. Each quadrant
    # uses the existing bounded inventory with its own pagination limit.
    w, s, e, n = bounds
    x, y = (w+e)/2, (s+n)/2
    images, truncated = {}, False
    for window in ((w,s,x,y), (x,s,e,y), (w,y,x,n), (x,y,e,n)):
        batch, full = survey.inventory(window, token)
        images.update(batch)
        truncated |= full
    return images, truncated


def choose(positions, visible, limit, initial=()):
    """Cover a wall only with a pair separated by >= 2 m. Reuse shared views."""
    options = defaultdict(list)
    for key in sorted(visible):
        for wall in visible[key]:
            options[wall].append(key)
    pairs = defaultdict(set)
    for wall, keys in options.items():
        # Limit dense sequences per wall. Sample across the spatial distribution
        # rather than allowing a single near-stationary sequence to dominate.
        ordered = sorted(keys, key=lambda k: (positions[k], k))
        if len(ordered) > 24:
            ordered = [ordered[round(i*(len(ordered)-1)/23)] for i in range(24)]
        for i, first in enumerate(ordered):
            for second in ordered[i+1:]:
                if math.dist(positions[first], positions[second]) >= 2:
                    pairs[first, second].add(wall)
    chosen = set(initial)
    covered = {wall for pair, walls in pairs.items() if set(pair) <= chosen for wall in walls}
    while len(chosen) < limit:
        best, rank = None, None
        for pair, walls in pairs.items():
            cost = len(set(pair)-chosen)
            gain = len(walls-covered)
            if not gain or not cost or cost+len(chosen) > limit:
                continue
            distance = math.dist(*(positions[k] for k in pair))
            score = (gain/cost, gain, min(distance, 10), pair)
            if rank is None or score > rank:
                rank, best = score, pair
        if best is None:
            break
        chosen.update(best)
        for pair, walls in pairs.items():
            if pair[0] in chosen and pair[1] in chosen:
                covered.update(walls)
    return sorted(chosen), len(covered)


def select(images, excluded, nearby, targets, obstacles, limit, checks=None, retry=False, trace=None, priority=()):
    positions, visible = {}, {}
    photos = trace.photos if trace is not None else Counter()
    # A tree or corner can hide the midpoint of a long wall. Try both half
    # segments after an unproductive pass. Actual 3-D sampling stays unchanged.
    probes = [targets]
    if retry:
        indices, a, b, normals = targets
        mid = (a+b)*.5
        probes.extend([(indices, a, mid, normals), (indices, mid, b, normals)])
    for key, item in images.items():
        if key in excluded:
            photos["history"] += 1
            continue
        xy = survey.location(item)
        heading = item.get("computed_compass_angle")
        if xy is None:
            photos["invalidLocation"] += 1
            continue
        if world_grid.tile_id(*world_grid.tile_at(*xy)) not in nearby:
            photos["outsideContext"] += 1
            continue
        if not isinstance(heading, (int,float)) or not math.isfinite(heading):
            photos["invalidHeading"] += 1
            continue
        hits = set()
        for probe in probes:
            hits.update(survey.visible_candidates(item, xy, probe, obstacles))
        if hits:
            positions[key], visible[key] = xy, hits
            if trace is not None:
                trace.visible(key, item, xy, hits & (checks or {}).keys())
        else:
            photos["noVisibleTarget"] += 1
    if not checks and not retry:
        return choose(positions, visible, limit)
    checks = checks or {}
    missing = {key: walls-checks.keys() for key, walls in visible.items()}
    # Reserve space for new coverage, then fill any unspent budget with pairs.
    initial, _ = choose(positions, missing, max(0, min(limit//2, limit-3)))
    earliest = {k: latest(w) for k,w in checks.items()}

    def allocate(preferred):
        chosen = set(initial)
        supplement(images, positions, visible, earliest, chosen, limit, preferred)
        if retry and len(chosen) < limit:
            supplement(images, positions, missing, dict.fromkeys(targets[0], ""), chosen, limit)
        return choose(positions, missing, limit, chosen)

    baseline = allocate(set())
    if not priority:
        return baseline
    preferred = {k for k,w in checks.items() if w["wallId"] in priority}
    require(trace is not None and len(preferred) == len(priority), "Invalid priority targets")
    available = trace.coverage(earliest, preferred, inventory=True)
    before = trace.coverage(earliest, checks, baseline[0])
    selected, after = baseline, before
    if available - before:
        # Compare the two complete allocations before any downloads.
        candidate = allocate(available)
        covered = trace.coverage(earliest, checks, candidate[0])
        if (candidate[1] >= baseline[1] and len(covered) >= len(before)
                and len(covered & preferred) > len(before & preferred)):
            selected, after = candidate, covered
    trace.priority = {"available": len((available | before | after) & preferred),
                      "baseline": len(before & preferred), "selected": len(after & preferred)}
    return selected


def measure(root, tiles, buildings, sid, limit, token, prior, targets, excluded, refine):
    tile = tiles[sid]
    ids, segments, scene = survey.context(root, tiles, buildings, tile)
    idx, a, b, normals = scene[0]
    owned = set(tile["buildingIds"])
    active = {k for k, segment in enumerate(segments) if ids[idx[k]] in owned
              and survey.wall_key(ids[idx[k]], segment) in targets}
    require(len(active) == len(targets), "Indexed targets do not match owner geometry")
    indices = np.array(sorted(active), dtype=int)
    focus = indices, a[indices], b[indices], normals[indices]
    w, s, e, n = tile["bounds"]
    bounds = (w-45, s-45, e+45, n+45)
    nearby = {key:t for key,t in tiles.items() if box(*bounds).intersects(box(*t["bounds"]))}
    terrain = survey.Terrain(root, nearby.values())
    images, truncated = inventory(bounds, token, refine)
    keys, predicted = select(images, excluded, nearby, focus, scene[-1], limit)
    skipped, observations = Counter(), defaultdict(list)
    analyzed = []
    for result in survey.stream_images([images[k] for k in keys], token):
        if isinstance(result, str):
            skipped[result] += 1
            continue
        meta, image = result
        camera = survey.Panorama if meta.get("is_pano") else survey.photos.Camera
        cam = camera(meta, (0,0), terrain, survey.PROJECT, image.shape[1], image.shape[0])
        if not np.isfinite(cam.c).all():
            skipped["unknown-ground"] += 1
            continue
        analyzed.append(str(meta["id"]))
        for k, chroma, rel, samples, brick in survey.measure(cam, image, scene):
            if k not in active:
                continue
            openings = survey.openings.detect(cam, image, segments[k], scene[3][idx[k]], scene[2][idx[k]])
            observations[k].append({"id": str(meta["id"]), "xy": cam.c[:2], "chroma": chroma,
                                    "rel": rel, "samples": samples, "brick": brick, "candidates": openings,
                                    "captured_at": meta.get("captured_at"), "rotation": bool(meta.get("computed_rotation"))})
    require(not keys or analyzed or set(skipped) <= {"unsupported-camera", "calibration", "unknown-ground"},
            "No usable transfers")
    roads = survey.road_index(root, tiles, tile)
    walls, rows = survey.export_rows(ids, segments, observations, buildings, roads, scene[-1], prior)
    stats = {"tile": sid, "refined": refine, "inventory": len(images), "truncated": truncated,
             "excluded": len(excluded.intersection(images)), "pairedTargets": predicted,
             "selected": len(keys), "analyzed": len(analyzed), "analyzedIds": sorted(analyzed),
             "skipped": dict(skipped), "acceptedSegments": len(walls), "matchedBuildings": len(rows),
             "baselineSegments": len(prior), "newSegments": len(walls)-len(prior),
             "likelyStreet": sum(w["frontage"] == "likely-street" for w in walls),
             "singleViewProposals": dict(Counter(kind for views in observations.values()
                                                 for v in views for kind, _ in v["candidates"])),
             "openings": dict(Counter(o["kind"] for w in walls for o in w.get("openings", [])))}
    return stats, walls, rows
