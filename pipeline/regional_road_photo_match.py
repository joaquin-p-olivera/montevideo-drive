"""Project measured paint onto a local road plane and score visible contrast."""
from copy import copy
import math
from itertools import combinations

import numpy as np
import shapely as geo

from regional_world import require

MODEL = "road-plane-v2"
HEIGHTS = {False: (1.25, 1.45, 1.65, 1.85, 2.05, 2.25), True: (1.75, 2., 2.25, 2.5, 2.75)}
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


def grid_camera(camera, project, lon, lat):
    """Convert the OpenSfM east/north basis into the projected grid at the camera."""
    x, y = project.transform(lon, lat)
    nx, ny = project.transform(lon, lat+.0001)
    a, b = nx-x, ny-y
    length = math.hypot(a, b)
    require(math.isfinite(length) and length > 0, "Invalid local north")
    a, b = a/length, b/length
    adjusted = copy(camera)
    adjusted.R = camera.R @ np.array([[b, -a, 0], [a, b, 0], [0, 0, 1]])
    adjusted.fwd = adjusted.R[2]
    return adjusted


def interpolate(rgb, uv):
    """Sample narrow strokes between pixel centres without rounding the projection."""
    x, y = uv.transpose(2, 0, 1)
    i, j = x.astype(int), y.astype(int)
    dx, dy = (x-i)[..., None], (y-j)[..., None]
    return ((1-dy)*((1-dx)*rgb[j, i]+dx*rgb[j, i+1])
            + dy*((1-dx)*rgb[j+1, i]+dx*rgb[j+1, i+1]))


def pixels(camera, rgb, xy, normal, height, fine=False):
    """Check both flanks at road level and discard samples with inadequate pixel separation."""
    grid = xy[None, :, :]+np.arange(-2., 2.01, .0625 if fine else .25)[:, None, None]*normal
    world = np.column_stack((grid.reshape(-1, 2), np.full(grid.size//2, camera.c[2]-height)))
    uv, visible = camera.project(world)
    uv = uv.reshape(*grid.shape)
    visible = visible.reshape(grid.shape[:2])
    distance = np.linalg.norm(grid-camera.c[:2], axis=2)
    visible &= (distance >= 5) & (distance <= 28)
    uv = np.where(visible[..., None], uv, 0)
    if fine:
        colors = interpolate(rgb, uv)
    else:
        x, y = np.rint(uv).astype(int).transpose(2, 0, 1)
        colors = rgb[y, x].astype(float)
    flank = 8 if fine else 2
    middle = slice(flank, -flank)
    left, right = slice(None, -2*flank), slice(2*flank, None)
    centers = colors[middle]
    gray = colors.mean(axis=2)
    valid = visible[middle] & visible[left] & visible[right]
    for other in (uv[left], uv[right]):
        separation = np.linalg.norm(uv[middle]-other, axis=2)
        valid &= (separation >= 2) & (separation <= 200)
    valid &= (np.minimum(gray[left], gray[right]) >= 22) & (gray[middle] < 250)
    contrast = gray[middle]-np.maximum(gray[left], gray[right])
    return centers, contrast, valid


def enough_paint(kind, count, n):
    required = .4 if kind in ("dashed", "paired") else .48
    return MINIMUM[kind] <= count <= n and count >= required*n


def score(row, groups, valid, hits):
    kind = row["kind"]
    ink = groups >= 0
    observed = valid & ink
    matched = hits & observed
    n, count = int(observed.sum()), int(matched.sum())
    if n < MINIMUM[kind] or n < .25*ink.sum():
        return None
    if kind == "dashed":
        gaps = valid & ~ink
        if gaps.sum() < 2 or (hits & gaps).sum() > .25*gaps.sum():
            return None
    if kind in ("dashed", "zebra"):
        strokes = np.bincount(groups[matched])
        if (strokes >= 2).sum() < (3 if kind == "dashed" else 4):
            return None
    if kind == "paired":
        first = groups < row["boundarySplit"]
        if min((matched & first).sum(), (matched & ~first).sum()) < 3:
            return None
    if not enough_paint(kind, count, n):
        return None
    return dict(samples=n, hits=count, fraction=round(count/n, 4))


def match(row, camera, rgb, trace, *, fine=False):
    xy, groups, normal = trace
    options = []
    visible = 0
    pano = getattr(camera, "panoramic", False)
    heights = HEIGHTS[pano] if fine else ((2., 2.5) if pano else (1.45, 1.85))
    for height in heights:
        colors, contrast, valid = pixels(camera, rgb, xy, normal, height, fine)
        visible = max(visible, int(valid[:, groups >= 0].sum(axis=1).max()))
        r, g, b = colors.transpose(2, 0, 1)
        if row.get("color") == "yellow":
            hits = (r-b >= 42) & (g-b >= 18) & (contrast >= 9)
        else:
            threshold = 24
            if fine:
                # Weber contrast recovers faded paint in shadow while retaining a noise floor.
                background = colors.mean(axis=2)-contrast
                threshold = np.clip(.22*background, 15, 30)
            hits = (np.ptp(colors, axis=2) <= 55) & (contrast >= threshold)
        if fine:
            # Allow a six-centimetre deviation either side of a stroke. Never pool across gaps.
            support = hits & valid
            hits = support[::2].copy()
            hits[1:] |= support[1::2]
            hits[:-1] |= support[1::2]
            valid = valid[::2]
        offsets = np.arange(-1.5, 1.51, .125) if fine else OFFSETS
        for i in np.flatnonzero((valid & hits).sum(axis=1) >= MINIMUM[row["kind"]]):
            offset = offsets[i]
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
