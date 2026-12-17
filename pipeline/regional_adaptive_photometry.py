"""Photometric estimates for new adaptive observations, in the survey's sRGB convention."""
from collections import Counter, defaultdict

import numpy as np
from shapely import LineString

import regional_mapillary as survey
from regional_world import require


MIN_WALLS = 3
photos = survey.photos
LUMA = survey.LUMA
FRAMES = {"balanced", "neutralFallback", "poorReference"}
SAMPLES = {"obstructed", "contaminated", "mixedEdge", "shadow", "retained"}


def white_balance(image):
    """Robust Gray Edge estimate on unsaturated luminance transitions in sRGB."""
    grid = image[::8, ::8].astype(float)
    if photos.clean(grid.reshape(-1,3)).sum() < 200:
        return None, "poorReference"
    # Use channel differences rather than the mean paint color. Only edges
    # with the same sign in all channels can vote. Ignore near-clipped pairs.
    votes = []
    for a,b in ((grid[:-1], grid[1:]), (grid[:,:-1], grid[:,1:])):
        delta = a-b
        valid = ((delta > 10).all(axis=2) | (delta < -10).all(axis=2))
        valid &= (np.minimum(a,b).min(axis=2)>10) & (np.maximum(a,b).max(axis=2)<249)
        votes.append(np.abs(delta[valid]))
    edges = np.concatenate(votes)
    if len(edges) >= 64:
        chroma = edges / (edges @ LUMA)[:,None]
        center = np.median(chroma,axis=0)
        spread = np.median(np.max(np.abs(chroma-center),axis=1))
        if spread <= .15 and np.max(np.abs(center-1)) <= .18:
            # Difference estimates amplify quantization in smooth scenes.
            # Refine only if a majority of the frame agrees across light levels.
            pixels = grid.reshape(-1,3)
            lum = pixels @ LUMA
            ratios = pixels / np.maximum(lum,1)[:,None]
            close = (lum>65) & (lum<220) & (np.max(abs(ratios-center),axis=1)<.04)
            if close.sum() > len(pixels)/2 and np.std(lum[close]) > 20:
                center = np.median(ratios[close],axis=0)
            return np.clip(1/center, .92, 1.08), "balanced"
    return np.ones(3), "neutralFallback"


def sample_points(k, camera, scene, *, dense=False):
    """Use the established wall grid and roof clearance before testing street objects."""
    (idx, starts, ends, normals), _, heights, grounds, tree = scene
    i, a, b, n = idx[k], starts[k], ends[k], normals[k]
    tall = heights[i] >= 25
    z = grounds[i]
    bottom = z + (6. if tall else 1.8)
    top = z + min(.75*heights[i], 30. if tall else 9.)
    points = []
    if top >= bottom+.4:
        rows = int(np.clip((top-bottom)/.7,2,8))
        columns = int(np.clip(np.linalg.norm(b-a),3,8))
        if dense:
            # Keep the original nodes and insert one midpoint in every interval.
            rows, columns = 2*rows-1, 2*columns-1
        zs = np.linspace(bottom, top, rows)
        for t in np.linspace(.1,.9,columns):
            xy = a+(b-a)*t + .05*n
            ray = LineString([camera.c[:2], xy+.25*n])
            block = max((grounds[j]+heights[j]+.3 for j in tree.query(ray, predicate="intersects")
                         if j != i), default=z)
            points.extend((*xy,h) for h in zs if h > block)
    return np.asarray(points)


def shadow_mask(rgb):
    """Exclude a darker band only with a supported brighter mode of matching hue."""
    lum = rgb @ LUMA
    upper = lum >= np.percentile(lum, 75)
    light = np.median(lum[upper])
    hue = rgb / lum[:,None]
    reference = np.median(hue[upper], axis=0)
    match = np.max(np.abs(hue-reference),axis=1) <= .05
    dark = match & (lum < .68*light)
    if dark.sum() >= 3 and (match & (lum >= .9*light)).sum() >= 4:
        return dark
    return np.zeros(len(rgb),dtype=bool)


def minimum(projected):
    return max(photos.MIN_SAMPLES, int(np.ceil(.45*projected)))


def sample(image, uv, blocked, sky, gain, stats):
    """Keep the original support denominator, including rejected obstacle rays."""
    stats["projected"] += len(uv)
    stats["obstructed"] += int(blocked.sum())
    x,y = uv[~blocked].astype(int).T
    patches = np.stack([image[y+dy,x+dx] for dy in (-1,0,1) for dx in (-1,0,1)],axis=1)
    px = np.median(patches,axis=1)
    valid = photos.clean(px) & (px.max(axis=1)<250) & (px.min(axis=1)>5)
    valid &= (px*gain).max(axis=1)<255
    if sky is not None:
        valid &= np.max(np.abs(px-sky),axis=1)>28
    stats["contaminated"] += int((~valid).sum())
    # A median on a pole, wire or high-contrast boundary can straddle surfaces.
    mixed = (np.max(np.abs(patches-px[:,None]),axis=2)>35).sum(axis=1) >= 3
    stats["mixedEdge"] += int((mixed & valid).sum())
    raw = px[valid & ~mixed]
    rgb = raw*gain
    shade = shadow_mask(rgb) if len(rgb) >= photos.MIN_SAMPLES else np.zeros(len(rgb),dtype=bool)
    stats["shadow"] += int(shade.sum())
    kept = rgb[~shade]
    stats["retained"] += len(kept)
    if len(kept) < minimum(len(uv)):
        return None
    return photos.dominant(kept), len(kept), photos.brick_fraction(raw[~shade])


def candidates(camera, scene):
    idx, a, b, normals = scene[0]
    delta = camera.c[:2] - (a+b)/2
    distance = np.linalg.norm(delta,axis=1)
    eligible = ((distance > 3) & (distance < photos.MAX_DIST)
                & (np.einsum("ij,ij->i",delta,normals) > np.cos(photos.MAX_INCIDENCE)*distance))
    if not isinstance(camera, survey.Panorama):
        eligible &= -delta @ camera.fwd[:2] > .3*distance
    return distance, eligible


def measure(camera, image, scene, obstacles, stats, sites=None, *, retry=None):
    if retry is not None and sites is None:
        sites = {}
    gain, status = white_balance(image)
    stats[status] += 1
    if gain is None:
        return []
    top = image[:image.shape[0]//10, ::4].reshape(-1,3).astype(float)
    light = top @ LUMA
    bright = top[light >= np.percentile(light,60)]
    sky = np.median(bright,axis=0) if len(bright)>20 and np.median(light)>110 else None
    idx = scene[0][0]
    distance, eligible = candidates(camera, scene)
    seen = []
    for k in np.flatnonzero(eligible):
        track = sites is not None and distance[k] <= 45
        if track:
            sites[k] = {}
        points = sample_points(k, camera, scene)
        if len(points) < photos.MIN_SAMPLES:
            continue
        uv, valid = camera.project(points)
        if valid.sum() < photos.MIN_SAMPLES:
            continue
        blocked = obstacles.blocked(camera.c, points[valid])
        counts = Counter()
        result = sample(image, uv[valid], blocked, sky, gain, counts)
        stats.update(counts)
        if track:
            sites[k] = dict(+counts)
        if result is not None:
            seen.append((k,*result))
    if len(seen) < MIN_WALLS:
        stats["fewWalls"] += 1
        return []
    # Equal weight per building prevents a long segmented facade dominating exposure.
    groups = defaultdict(list)
    for k, color, _, _ in seen:
        groups[idx[k]].append(color @ LUMA)
    reference = np.median([np.median(v) for v in groups.values()])
    if retry is not None:
        retry(sky, gain, reference)
    return [(k, color/(color @ LUMA), (color @ LUMA)/reference, count, brick)
            for k,color,count,brick in seen if distance[k] <= 45]


def validate(stats, analyzed):
    require(isinstance(stats,dict) and stats.keys() <= FRAMES | SAMPLES | {"fewWalls","projected"}
            and all(type(n) is int and n >= 0 for n in stats.values())
            and sum(stats.get(k,0) for k in FRAMES) == analyzed
            and stats.get("fewWalls",0) <= analyzed-stats.get("poorReference",0)
            and sum(stats.get(k,0) for k in SAMPLES) == stats.get("projected",0)
            and (analyzed > stats.get("poorReference",0) or not stats.get("projected",0)),
            "Invalid photometry counters")
