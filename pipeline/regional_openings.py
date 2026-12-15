"""Provisional multi-view openings in metres along a canonical wall segment."""
import math

import numpy as np
from scipy import ndimage


def classify(width, height, sill):
    if sill <= .45 and 1.7 <= height <= 3.4:
        if 2.2 <= width <= 5.5:
            return "garage"
        if .65 <= width <= 1.55:
            return "door"
    if sill >= .55 and .45 <= width <= 3.2 and .55 <= height <= 2.4:
        return "window"
    return None


def rectangles(gray, valid, scale=16):
    """Dark, enclosed rectangles with wall support on both sides and above."""
    if valid.sum() < scale**2:
        return []
    # One threshold tends to join panes to shadows or split them at mullions.
    bright = np.percentile(gray[valid], 80)
    found = []
    for fraction in (.68, .48, .83):
        for kind, rect in components(gray, valid, scale, fraction * bright):
            if not any(overlap(rect, other) > .5 for _, other in found):
                found.append((kind, rect))
    return found


def components(gray, valid, scale, threshold):
    candidate = ndimage.binary_opening((gray < threshold) & valid, np.ones((3, 3)))
    candidate = ndimage.binary_closing(candidate, np.ones((4, 4)))
    labels, _ = ndimage.label(candidate)
    found = []
    for label, (y, x) in enumerate(ndimage.find_objects(labels), 1):
        w, h = x.stop-x.start, y.stop-y.start
        kind = classify(w/scale, h/scale, y.start/scale)
        if not kind or x.start < 3 or x.stop+3 > gray.shape[1] or y.stop+3 > gray.shape[0]:
            continue
        if (labels[y, x] == label).mean() < .66:
            continue
        border = (slice(y.start, y.stop+3), slice(x.start-3, x.stop+3))
        if not valid[border].all():
            continue
        if any(edge.mean() < gray[y, x].mean()+16 for edge in
               (gray[y, x.start-3:x.start], gray[y, x.stop:x.stop+3], gray[y.stop:y.stop+3, x])):
            continue
        found.append((kind, np.array([x.start, y.start, w, h], dtype=float)/scale))
    return found


def detect(cam, image, segment, ground, height, scale=16):
    """Resample a facade plane through the calibrated camera, bottom row first."""
    _, a, b, _ = segment
    a, b = sorted((a, b), key=tuple)
    length = np.linalg.norm(b-a)
    if length < 1 or height < 2:
        return []
    u, z = np.meshgrid((np.arange(int(length*scale))+.5)/scale,
                       (np.arange(int(min(12., .9*height)*scale))+.5)/scale)
    xy = a + (b-a)*u.ravel()[:, None]/length
    uv, ok = cam.project(np.column_stack((xy, z.ravel()+ground)))
    px = np.zeros(len(ok))
    x, y = uv[ok].astype(int).T
    px[ok] = image[y, x] @ np.array([.2126, .7152, .0722])
    return rectangles(px.reshape(z.shape), ok.reshape(z.shape), scale)


def overlap(a, b):
    intersection = np.maximum(0, np.minimum(a[:2]+a[2:], b[:2]+b[2:])-np.maximum(a[:2], b[:2]))
    area = np.prod(intersection)
    return area/(a[2]*a[3]+b[2]*b[3]-area)


def consensus(views):
    """One vote per image and cluster. Suppress conflicting overlapping classes."""
    groups = []
    for view in sorted(views, key=lambda v: v["id"]):
        for kind, rect in view.get("candidates", []):
            group = next((g for g in groups if g[0] == kind and overlap(g[1], rect) >= .45), None)
            if group is None:
                group = (kind, rect, {})
                groups.append(group)
            group[2].setdefault(view["id"], (rect, view["xy"]))
    result, accepted = [], []
    for kind, _, votes in sorted(groups, key=lambda g: -len(g[2])):
        if not any(math.dist(a[1], b[1]) >= 2 for a in votes.values() for b in votes.values()):
            continue
        rect = np.median([v[0] for v in votes.values()], axis=0)
        if any(overlap(rect, other) > .1 for other in accepted):
            continue
        accepted.append(rect)
        result.append({"kind": kind, "rectM": rect.round(3).tolist(), "imageIds": sorted(votes),
                       "status": "candidate"})
    return result
