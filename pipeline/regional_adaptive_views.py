"""Bounded dense-street inventory and multi-view facade evidence. No image persistence."""
from collections import Counter, defaultdict, deque
from itertools import combinations
import math
from urllib.parse import urlencode

import numpy as np
from shapely import box

import regional_adaptive_diagnostics as diagnostics
import regional_adaptive_gaps as gaps
import regional_adaptive_comparison as comparison
import regional_adaptive_controls as controls
import regional_adaptive_partners as partners
import regional_adaptive_visibility as visibility
import regional_adaptive_selection as selection
import regional_facade_ai as ai
import regional_facade_ai_rectified as rectified
import regional_mapillary as survey
import regional_revisit_views as revisit
from regional_pbr_survey import projection
from regional_world import require


def split(bounds):
    w, s, e, n = bounds
    x, y = (w+e)/2, (s+n)/2
    return ((w,s,x,y), (x,s,e,y), (w,y,x,n), (x,y,e,n))


def inventory(bounds, token, budget, depth=4, windows=None):
    """Traverse saturated leaves breadth first. Keep parent results even on exhaustion."""
    require(1 <= budget <= 128 and 0 <= depth <= gaps.MAX_DEPTH, "Invalid inventory limits")
    root = survey.INVERSE.transform_bounds(*bounds)
    queue = deque()
    if windows is not None:
        require(windows, "Empty inventory frontier")
        gaps.validate_paths(windows, len(windows), depth)
    for path in windows or [""]:
        window = root
        for digit in path:
            window = split(window)[int(digit)]
        queue.append((window, path))
    saturated = []
    images, depths = {}, Counter()
    pages = duplicates = subdivided = 0
    while queue and pages < budget:
        window, path = queue.popleft()
        level = len(path)
        depths[level] += 1
        url = survey.GRAPH+"images?"+urlencode({"fields": survey.FIELDS, "limit": 200,
                                                "bbox": ",".join(map(str, window))})
        visited = set()
        for _ in range(8 if windows and level == depth else 3):
            if url in visited or pages == budget:
                break
            visited.add(url)
            page = survey.fetch(url, token)
            pages += 1
            rows = page["data"]
            require(isinstance(rows, list), "Invalid Graph page")
            for row in rows:
                key = str(row["id"])
                require(key.isascii() and key.isdigit(), "Invalid image identifier")
                duplicates += key in images
                images.setdefault(key, row)
            url = page.get("paging", {}).get("next")
            if not url:
                break
        if url or len(rows) >= 200:
            if level == depth:
                saturated.append(path)
            else:
                subdivided += 1
                queue.extend((child, path+str(i)) for i, child in enumerate(split(window)))
    # Keep untouched siblings ahead of leaves that exhausted the depth cap.
    frontier = [path for _, path in queue] + saturated
    return images, {"pages": pages, "subdivisions": subdivided, "maxDepth": max(depths),
                    "unresolved": len(frontier), "frontier": frontier,
                    "duplicates": duplicates, "uniqueImages": len(images)}


def material_vote(sample):
    """Per-image cue using the same color normalization as the aggregate estimator."""
    rgb = np.clip(sample["chroma"] * np.clip(.78 * sample["rel"], .22, .93), 0, 1)
    brick = sample["brick"]
    return survey.facades.from_photo((rgb, brick, 1, int(brick >= .33)), None, None)[0]


def material(samples, estimate):
    usable = [s for s in samples if s["rotation"] and s["date"] is not None]
    votes = {s["id"]: material_vote(s) for s in usable}
    pairs = [sorted((a["id"], b["id"])) for a, b in combinations(usable, 2)
             if ai.independent(a, b) and votes[a["id"]] == votes[b["id"]] == estimate
             and np.max(np.abs(a["chroma"]-b["chroma"])) <= .06]
    if not pairs or sum(v == estimate for v in votes.values())*2 <= len(votes):
        return {"status": "review", "votes": dict(Counter(votes.values()))}
    return {"status": "candidate", "kind": estimate, "imageIds": min(pairs),
            "votes": dict(Counter(votes.values()))}


def recognize(mapped, image, detector):
    """Detect on a full frame and assign each box to at most one supported plane."""
    detections = [d for d in detector(image) if d[0] in ("window", "door", "balcony")]
    return ai.assign(mapped, detections)


def paired_frames(groups, limit):
    """Spend inference on pairs that actually measured the same area of an accepted wall."""
    pairs = defaultdict(set)
    for wid, samples in groups.items():
        for a, b in combinations(samples, 2):
            if ai.independent(a, b) and np.count_nonzero(a["mask"] & b["mask"]) >= rectified.SCALE**2:
                pairs[tuple(sorted((a["id"], b["id"])))].add(wid)
    selected, covered = set(), set()
    while len(selected) < limit:
        choices = []
        for pair, walls in pairs.items():
            cost = len(set(pair)-selected)
            gain = len(walls-covered)
            if cost and gain and len(selected)+cost <= limit:
                choices.append((gain/cost, gain, pair))
        if not choices:
            break
        selected.update(max(choices)[2])
        for (a, b), walls in pairs.items():
            if a in selected and b in selected:
                covered.update(walls)
    return sorted(selected), covered


def wall_projection(cam, wall, obstacles):
    return projection(cam, {**wall, "baseLocal": [0, wall["baseM"], 0],
                            "sizeM": [math.dist(*wall["endpoints"]), wall["heightM"]]}, obstacles)


def sampling_context(root, tiles, owners, sid, targets):
    """Use identical geometry, terrain and blockers when rechecking archived views."""
    tile = tiles[sid]
    ids, segments, scene = survey.context(root, tiles, owners, tile)
    idx = scene[0][0]
    owned = set(tile["buildingIds"])
    focus = {k: survey.wall_key(ids[idx[k]], segment) for k, segment in enumerate(segments)
             if ids[idx[k]] in owned and survey.wall_key(ids[idx[k]], segment) in targets}
    require(len(focus) == len(targets) and set(focus.values()) == targets, "Stale target geometry")
    w, s, e, n = tile["bounds"]
    bounds = (w-45, s-45, e+45, n+45)
    nearby = {key:t for key,t in tiles.items() if box(*bounds).intersects(box(*t["bounds"]))}
    terrain = survey.Terrain(root, nearby.values())
    # Reference walls can lie beyond the 45 m target halo.
    region = box(*bounds).buffer(survey.photos.MAX_DIST+10)
    blockers = visibility.inventory(root, (t for t in tiles.values() if region.intersects(box(*t["bounds"]))))
    return ids, segments, scene, focus, bounds, nearby, terrain, blockers


def camera_for(meta, image, terrain):
    camera = survey.Panorama if meta.get("is_pano") else survey.photos.Camera
    return camera(meta, (0, 0), terrain, survey.PROJECT, image.shape[1], image.shape[0])


def scan(root, tiles, owners, sid, plan, token, prior, targets, excluded, fronts, detector):
    tile = tiles[sid]
    ids, segments, scene, focus, bounds, nearby, terrain, blockers = sampling_context(root, tiles, owners, sid, targets)
    _, a, b, normals = scene[0]
    indices = np.array(sorted(focus), dtype=int)
    old = {w["wallId"]: w for w in prior}
    checks = {k: old[wid] for k, wid in focus.items() if wid in old}
    policy = plan.get("search", {}).get(sid, {"pages": plan["pageLimit"], "depth": 4})
    images, coverage = inventory(bounds, token, policy["pages"], policy["depth"], policy.get("windows"))
    if policy.get("windows") and policy["windows"] != list("0123"):
        coverage["partialScope"] = True
    trace = diagnostics.Trace()
    screen = (selection.Screen(images, terrain, scene, blockers, recovery=bool(policy.get("recovery")))
              if policy.get("preflight") else None)
    visible_missing = {}
    missed = {} if policy.get("recovery") and screen is not None else None
    keys, paired = revisit.select(images, excluded, nearby, (indices, a[indices], b[indices], normals[indices]),
                                  scene[-1], plan.get("initialLimit", plan["photoLimit"]), checks, policy.get("retry", False), trace,
                                  priority=policy.get("priority", ()), prefer_support=True, preflight=screen,
                                  missing_views=visible_missing, missed=missed)
    if missed is not None:
        original = set(keys)
        keys, gained, tests = selection.rescue_pairs(screen, missed, visible_missing, trace, keys,
                                                     focus.keys() - checks.keys(), plan["initialLimit"])
        paired += gained
    trace.photos["notSelected"] = len(trace.positions)-len(keys)
    paired_colors = comparison.Comparison(focus, checks)
    frames = {}
    skipped, observations, neural = Counter(), defaultdict(list), defaultdict(list)
    analyzed = []
    for result in survey.stream_images([images[key] for key in keys], token):
        if isinstance(result, str):
            skipped[result] += 1
            continue
        meta, image = result
        cam = camera_for(meta, image, terrain)
        if not np.isfinite(cam.c).all():
            skipped["unknown-ground"] += 1
            continue
        key = str(meta["id"])
        analyzed.append(key)
        hit_missing = hit_check = False
        clear = visibility.ClearView(cam, blockers)
        for k, row in paired_colors.measure(meta, cam, image, scene, blockers).items():
            wid = focus[k]
            day = row["date"]
            observations[k].append(row)
            hit_missing |= k not in checks
            hit_check |= k in checks
            if k in checks or day is None or not row["rotation"]:
                continue
            wall = fronts[wid]
            patch = wall_projection(clear, wall, scene[-1])
            if patch is None:
                continue
            rgb, mask = rectified.rectify_rgb(image, patch)
            row["candidates"] = []
            for kind, rect in survey.openings.rectangles(rgb[::-1] @ survey.LUMA, mask[::-1], rectified.SCALE):
                if wall["reverseAlong"]:
                    rect[0] = math.dist(*wall["endpoints"])-rect[0]-rect[2]
                row["candidates"].append((kind, rect))
            if detector is not None:
                row["mask"] = mask
                frames[key] = (clear, image, day)
        if hit_missing:
            trace.photos["both" if hit_check else "missingOnly"] += 1
        else:
            trace.photos["checkOnly" if hit_check else "noTargetSamples"] += 1
    trace.photos["skipped"] = sum(skipped.values())
    require(not keys or analyzed or set(skipped) <= {"unsupported-camera", "calibration", "unknown-ground"},
            "No usable downloads")
    if screen is not None:
        useful = {v["id"] for group in observations.values() for v in group}
        screening = screen.summary(set(analyzed), useful)
    extra = {}
    if policy.get("controlLimit"):
        extra["controls"] = controls.acquire(screen, focus, observations, set(analyzed),
                                             policy["controlLimit"], token, camera_for)
    retries = paired_colors.recover(observations, scene, blockers)
    confirmed, reasons = {}, {}
    for k, wall in checks.items():
        reason, rows = comparison.check(k, wall, observations.pop(k, []), trace, keys, analyzed)
        reasons[focus[k]] = reason
        if rows:
            confirmed[focus[k]] = rows
    partner_rows = {}
    if policy.get("partnerLimit"):
        blocked = set(keys)
        if screen is not None:
            blocked.update(old_key for old_key, _ in screen.swaps.values())
        missing_focus = {k: wid for k,wid in focus.items() if k not in checks}
        partner_data = partners.acquire(missing_focus, observations, retries, visible_missing, trace, images,
                                        (terrain, scene, blockers), blocked, policy["partnerLimit"], token,
                                        camera_for, paired_colors.light)
        extra["partners"] = partner_data
        partner_rows = partner_data["walls"]
        trace.photos["notSelected"] -= len(partner_data["frames"])
        for key, frame in partner_data["frames"].items():
            if frame is None:
                skipped["partner-unavailable"] += 1
                trace.photos["skipped"] += 1
            else:
                analyzed.append(key)
    roads = survey.road_index(root, tiles, tile)
    walls, rows = survey.export_rows(ids, segments, observations, owners, roads, scene[-1], prior)
    accepted = {wall["wallId"]: wall for wall in walls if wall["wallId"] in targets and wall["wallId"] not in old}
    details = {}
    for k, samples in observations.items():
        wid = focus[k]
        if wid in accepted:
            wall = accepted[wid]
            # Keep only groups with an independent pair from the same survey period.
            for hit in wall["openings"]:
                votes = [v for v in samples if v["id"] in hit["imageIds"]]
                hit["imageIds"] = sorted({v["id"] for pair in combinations(votes, 2)
                                          if ai.independent(*pair) for v in pair})
            wall["openings"] = [h for h in wall["openings"] if h["imageIds"]]
            details[wid] = {"material": material(samples, wall["estimatedMaterial"])}
    # Use only calibrated, co-visible frames from the same time period. Reproject
    # selected pairs instead of holding the dense UV grids for the whole sector.
    visible = {focus[k]: [s for s in group if "mask" in s]
               for k, group in observations.items() if focus[k] in accepted}
    selected, paired_walls = paired_frames(visible, plan["aiFrames"])
    for key in selected:
        cam, image, day = frames[key]
        mapped = {wid: wall_projection(cam, fronts[wid], scene[-1])
                  for wid in sorted(visible) if any(v["id"] == key for v in visible[wid])}
        for wid, hits in recognize(mapped, image, detector).items():
            if wid in paired_walls:
                neural[wid].append({"id": key, "date": day, "xy": cam.c[:2], "hits": hits})
    for wid, group in neural.items():
        if wid in details:
            details[wid]["streetFacingCandidates"] = ai.consensus(group)
    missing = {wid: "singleView" if wid in retries or wid in partner_rows else diagnostics.missing_reason(observations.get(k, []), wid in accepted)
               for k, wid in focus.items() if k not in checks}
    comparison_data = paired_colors.finish(checks, reasons, missing, trace, keys, set(policy.get("priority", ())))
    missing.update({wid: r["decision"] for wid, r in retries.items()})
    missing.update(partners.decisions(extra.get("partners", {})))
    stats = {"tile": sid, "diagnostics": {"photos": dict(trace.photos), "missing": dict(Counter(missing.values())),
                                          "checks": reasons}, "adaptivePass": plan["passes"][sid]+1, "inventory": len(images),
             "search": coverage, "inferences": len(selected), "pairedWalls": len(paired_walls),
             "wallsWithHits": len(neural), "truncated": bool(coverage["unresolved"]), "pairedTargets": paired,
             "confirmedColors": len(confirmed), "limitedTargets": len(checks),
             "excluded": len(excluded.intersection(images)), "selected": len(analyzed) + sum(skipped.values()),
             "analyzed": len(analyzed),
             "analyzedIds": sorted(analyzed), "skipped": dict(skipped), "acceptedSegments": len(walls),
             "matchedBuildings": len(rows), "baselineSegments": len(prior), "newSegments": len(accepted),
             "likelyStreet": sum(w["frontage"] == "likely-street" for w in walls),
             "singleViewProposals": dict(Counter(kind for group in observations.values()
                                                 for v in group for kind, _ in v.get("candidates", [])))}
    stats["diagnostics"]["photometry"] = dict(paired_colors.light)
    if screen is not None:
        stats["diagnostics"]["preflight"] = screening
    if missed is not None:
        added = set(keys) - original
        stats["diagnostics"]["rescue"] = dict(tested=tests, extraPairs=gained, selected=len(added),
                                              analyzedIds=sorted(added & set(analyzed)))
    if policy.get("priority"):
        stats["diagnostics"]["allocation"] = trace.allocation
        stats["diagnostics"]["priority"] = {**trace.priority, "expedite": policy["expedite"]}
    return {"report": stats, "walls": walls, "buildings": rows, "details": details,
            "comparison": comparison_data, "resampling": retries, "colorChecks": confirmed, **extra}
