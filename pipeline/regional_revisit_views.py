"""Pick new pairs of camera positions only for unmeasured street fronts."""
from collections import Counter, defaultdict
import math

import numpy as np
from shapely import box

import regional_adaptive_exchange as exchange
from regional_adaptive_recovery import capture_day, latest, supplement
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


def pair_options(positions, visible):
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
    return pairs


def choose(positions, visible, limit, initial=()):
    return choose_pairs(positions, pair_options(positions, visible), limit, initial)


def pair_support(positions, images, pairs, targets, targets_by_key):
    """Estimate the weaker view's angular support before downloading either photo."""
    indices, a, b, normals = targets
    rows = dict(zip(indices, zip((a+b)*.5, normals, np.linalg.norm(b-a, axis=1))))
    scores, dates = {}, {}
    for key, (x, y) in positions.items():
        item = images[key]
        angle = math.radians(item["computed_compass_angle"])
        dates[key] = capture_day(item.get("captured_at"))
        scores[key] = {}
        for wall in targets_by_key[key]:
            (mx, my), (nx, ny), width = rows[wall]
            dx, dy = mx-x, my-y
            distance = max(1., math.hypot(dx, dy))
            incidence = max(0., -(dx*nx+dy*ny)/distance)
            center = 1. if item.get("is_pano") else max(0., (dx*math.sin(angle)+dy*math.cos(angle))/distance)
            scores[key][wall] = min(1., width*incidence/distance)*center
    return {(u, v): (sum(min(scores[u][w], scores[v][w]) for w in sorted(walls))/len(walls),
                     min(dates[u], dates[v]).toordinal() if dates[u] and dates[v] else 0)
            for (u, v), walls in pairs.items()}


def choose_pairs(positions, pairs, limit, initial=(), support=None, deferred=frozenset()):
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
            boost = len((walls-covered) & deferred) if deferred else 0
            score = ((gain+boost)/cost, boost, gain, support[pair] if support else (), min(distance, 10), pair)
            if rank is None or score > rank:
                rank, best = score, pair
        if best is None:
            break
        chosen.update(best)
        for pair, walls in pairs.items():
            if pair[0] in chosen and pair[1] in chosen:
                covered.update(walls)
    return sorted(chosen), len(covered)


def select(images, excluded, nearby, targets, obstacles, limit, checks=None, retry=False, trace=None, priority=(),
           prefer_support=False, preflight=None, missing_views=None, missed=None, deferred=frozenset()):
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
            if missed is not None:
                missed[key] = xy
    checks = checks or {}
    missing = {key: walls-checks.keys() for key, walls in visible.items()}
    # Reserve space for new coverage, then fill any unspent budget with pairs.
    if missing_views is not None:
        missing_views.update(missing)
    pairs = pair_options(positions, missing)
    earliest = {k: latest(w) for k,w in checks.items()}

    def allocate(preferred, support=None):
        if not checks and not retry:
            return choose_pairs(positions, pairs, limit, support=support, deferred=deferred)
        initial, _ = choose_pairs(positions, pairs, max(0, min(limit//2, limit-3)), support=support, deferred=deferred)
        chosen = set(initial)
        supplement(images, positions, visible, earliest, chosen, limit, preferred)
        if retry and len(chosen) < limit:
            supplement(images, positions, missing, dict.fromkeys(targets[0], ""), chosen, limit)
        return choose_pairs(positions, pairs, limit, chosen, support, deferred)

    baseline = allocate(set())
    # Priority exchanges have their own control. For ordinary batches compare
    # complete allocations, since an early tie can change later pair coverage.
    if prefer_support and not priority and pairs:
        support = pair_support(positions, images, pairs, targets, missing)
        candidate = allocate(set(), support)
        if candidate[0] != baseline[0] and len(candidate[0]) <= len(baseline[0]) and candidate[1] >= baseline[1]:
            if not checks or (trace is not None and trace.coverage(earliest, earliest, baseline[0])
                              <= trace.coverage(earliest, earliest, candidate[0])):
                baseline = candidate
    if not priority:
        if preflight is not None:
            return preflight(baseline, visible, pairs, earliest, trace)
        return baseline
    preferred = {k for k,w in checks.items() if w["wallId"] in priority}
    require(trace is not None and len(preferred) == len(priority), "Invalid priority targets")
    return exchange.optimize(baseline, allocate, pairs, trace, earliest, preferred)


def measure(root, tiles, buildings, sid, limit, token, prior, targets, excluded, refine, *, follow_up=None):
    tile = tiles[sid]
    ids, segments, scene = survey.context(root, tiles, buildings, tile)
    idx, a, b, normals = scene[0]
    owned = set(tile["buildingIds"])
    requested = targets | follow_up.walls.keys() if follow_up else targets
    labels = {k: survey.wall_key(ids[idx[k]], segment) for k, segment in enumerate(segments) if ids[idx[k]] in owned}
    active = {k: wid for k, wid in labels.items() if wid in requested}
    require(len(active) == len(requested) and set(active.values()) == requested, "Indexed targets do not match owner geometry")
    indices = np.array(sorted(active), dtype=int)
    focus = indices, a[indices], b[indices], normals[indices]
    w, s, e, n = tile["bounds"]
    bounds = (w-45, s-45, e+45, n+45)
    nearby = {key:t for key,t in tiles.items() if box(*bounds).intersects(box(*t["bounds"]))}
    terrain = survey.Terrain(root, nearby.values())
    if follow_up:
        images, truncated, keys, predicted = follow_up.select(
            bounds, token, excluded, nearby, focus, scene[-1], limit, active)
        refine = bool(follow_up.search["subdivisions"] or follow_up.windows)
    else:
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
        if follow_up and follow_up.deferred is not None:
            follow_up.sample(cam, image, scene, meta)
        for k, chroma, rel, samples, brick in survey.measure(cam, image, scene):
            if k not in active:
                continue
            openings = survey.openings.detect(cam, image, segments[k], scene[3][idx[k]], scene[2][idx[k]])
            observations[k].append({"id": str(meta["id"]), "xy": cam.c[:2], "chroma": chroma,
                                    "rel": rel, "samples": samples, "brick": brick, "candidates": openings,
                                    "captured_at": meta.get("captured_at"), "rotation": bool(meta.get("computed_rotation"))})
    require(not keys or analyzed or set(skipped) <= {"unsupported-camera", "calibration", "unknown-ground"},
            "No usable transfers")
    if follow_up:
        follow_up.assess(observations, keys, analyzed)
    roads = survey.road_index(root, tiles, tile)
    walls, rows = survey.export_rows(ids, segments, observations, buildings, roads, scene[-1], prior)
    stats = {"tile": sid, "refined": refine, "inventory": len(images), "truncated": truncated,
             "excluded": len(excluded.intersection(images)), "pairedTargets": predicted,
             "selected": len(keys), "selectedIds": sorted(map(str, keys)), "analyzed": len(analyzed), "analyzedIds": sorted(analyzed),
             "skipped": dict(skipped), "acceptedSegments": len(walls), "matchedBuildings": len(rows),
             "baselineSegments": len(prior), "newSegments": len(walls)-len(prior),
             "likelyStreet": sum(w["frontage"] == "likely-street" for w in walls),
             "singleViewProposals": dict(Counter(kind for views in observations.values()
                                                 for v in views for kind, _ in v["candidates"])),
             "openings": dict(Counter(o["kind"] for w in walls for o in w.get("openings", [])))}
    if follow_up:
        stats.update(follow_up.report(observations, walls))
    return stats, walls, rows
