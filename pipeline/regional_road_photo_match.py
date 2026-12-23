"""Project measured paint onto a local road plane and score visible contrast."""
import math
from itertools import combinations

import numpy as np
import shapely as geo

from regional_world import require

OFFSETS = np.arange(-1.5, 1.51, .25)
MINIMUM = {"solid": 10, "dashed": 6, "paired": 8, "stop-line": 6, "zebra": 10}


def samples(row):
    """Preserve stroke breaks. Use gaps between dashes as negative controls."""
    points, groups, gaps = [], [], []
    paths = row["pathsXY"]
    for i, path in enumerate(paths):
        line = geo.LineString(path)
        require(line.is_valid and 0 < line.length < 2048, "Invalid photo target")
        step = line.length/math.ceil(line.length/.3)
        xy = geo.get_coordinates(geo.line_interpolate_point(line, np.arange(.5*step, line.length, step)))
        points.extend(xy)
        groups.extend([i]*len(xy))
        if i and row["kind"] == "dashed":
            a, b = np.array(paths[i-1][-1]), np.array(path[0])
            if 1 <= np.linalg.norm(a-b) <= 9:
                gaps.append((a+b)/2)
    vector = np.subtract(paths[0][-1], paths[0][0])
    if row["kind"] in ("solid", "dashed", "stop-line"):
        vector = np.subtract(paths[-1][-1], paths[0][0])
    size = np.linalg.norm(vector)
    require(size > 0, "Missing paint orientation")
    normal = np.array([-vector[1], vector[0]])/size
    return np.array(points+gaps), np.array(groups+[-1]*len(gaps)), normal


def pixels(camera, rgb, xy, normal, height):
    """Check both flanks at road level and discard samples with inadequate pixel separation."""
    grid = xy[None, :, :]+np.arange(-2., 2.01, .25)[:, None, None]*normal
    world = np.column_stack((grid.reshape(-1, 2), np.full(grid.size//2, camera.c[2]-height)))
    uv, visible = camera.project(world)
    uv = uv.reshape(*grid.shape)
    visible = visible.reshape(grid.shape[:2])
    distance = np.linalg.norm(grid-camera.c[:2], axis=2)
    visible &= (distance >= 5) & (distance <= 28)
    uv = np.where(visible[..., None], uv, 0)
    x, y = np.rint(uv).astype(int).transpose(2, 0, 1)
    colors = rgb[y, x].astype(float)
    centers = colors[2:-2]
    gray = colors.mean(axis=2)
    valid = visible[2:-2] & visible[:-4] & visible[4:]
    for other in (uv[:-4], uv[4:]):
        separation = np.linalg.norm(uv[2:-2]-other, axis=2)
        valid &= (separation >= 2) & (separation <= 200)
    valid &= (np.minimum(gray[:-4], gray[4:]) >= 22) & (gray[2:-2] < 250)
    contrast = gray[2:-2]-np.maximum(gray[:-4], gray[4:])
    return centers, contrast, valid


def score(row, groups, valid, hits):
    kind = row["kind"]
    ink = groups >= 0
    observed = valid & ink
    matched = hits & observed
    n, count = int(observed.sum()), int(matched.sum())
    if n < MINIMUM[kind] or n < .25*ink.sum():
        return None
    required = .48
    if kind == "dashed":
        gaps = valid & ~ink
        if gaps.sum() < 2 or (hits & gaps).sum() > .25*gaps.sum():
            return None
        required = .4
    if kind in ("dashed", "zebra"):
        strokes = np.bincount(groups[matched])
        if (strokes >= 2).sum() < (3 if kind == "dashed" else 4):
            return None
    if kind == "paired":
        first = groups < row["boundarySplit"]
        if min((matched & first).sum(), (matched & ~first).sum()) < 3:
            return None
        required = .4
    if count < MINIMUM[kind] or count < required*n:
        return None
    return dict(samples=n, hits=count, fraction=round(count/n, 4))


def match(row, camera, rgb, trace):
    xy, groups, normal = trace
    options = []
    visible = 0
    for height in ((2., 2.5) if getattr(camera, "panoramic", False) else (1.45, 1.85)):
        colors, contrast, valid = pixels(camera, rgb, xy, normal, height)
        visible = max(visible, int(valid[:, groups >= 0].sum(axis=1).max()))
        r, g, b = colors.transpose(2, 0, 1)
        if row.get("color") == "yellow":
            hits = (r-b >= 42) & (g-b >= 18) & (contrast >= 9)
        else:
            hits = (np.ptp(colors, axis=2) <= 55) & (contrast >= 24)
        for i, offset in enumerate(OFFSETS):
            result = score(row, groups, valid[i], hits[i])
            if result:
                options.append(dict(result, offsetM=float(offset), heightM=height))
    if not options:
        return dict(status="low-contrast" if visible >= MINIMUM[row["kind"]] else "not-visible")
    options.sort(key=lambda a: (a["fraction"], a["hits"], -abs(a["offsetM"])), reverse=True)
    best = options[0]
    if any(abs(x["offsetM"]-best["offsetM"]) >= .75 and
           best["fraction"]-x["fraction"] < .08 for x in options[1:]):
        return dict(status="ambiguous-peak")
    return dict(status="response", **best)


def decide(views):
    """Require agreement at separated camera centres. Count one sequence only once."""
    responses = [v for v in views if v["status"] == "response"]
    if not responses:
        return dict(decision="inconclusive" if views else "unobserved")
    offsets = [v["offsetM"] for v in responses]
    if max(offsets)-min(offsets) > .5:
        return dict(decision="conflicting-views")
    pairs = [(a, b) for a, b in combinations(responses, 2)
             if a["sequence"] and b["sequence"] and a["sequence"] != b["sequence"]
             and a["photo"] != b["photo"] and math.dist(a["xy"], b["xy"]) >= 4]
    if not pairs:
        return dict(decision="single-source")
    if max(map(abs, offsets)) <= .5:
        return dict(decision="corroborated")
    if min(map(abs, offsets)) >= .75:
        return dict(decision="offset-review", suggestedOffsetM=float(np.median(offsets)))
    return dict(decision="borderline")
