"""Bounded camera registration against independently mapped curb geometry."""
import math

import numpy as np
from scipy import ndimage
from scipy.optimize import least_squares
from scipy.spatial import cKDTree
import shapely as geo

from regional_pilot_vision import HEIGHT, WIDTH


def curb_samples(road, walk, terrain, origin):
    if road.is_empty or walk.is_empty:
        return np.empty((0, 3))
    xy = geo.get_coordinates(geo.segmentize(road.boundary, .35))
    xy = np.unique(xy, axis=0)
    # Avoid mistaking tile clipping edges for a physical curb.
    xy = xy[((xy > .25) & (xy < 255.75)).all(axis=1)]
    geo.prepare(walk)
    xy = xy[geo.dwithin(walk, geo.points(xy), .65)]
    heights = np.array([terrain.at(x+origin[0], y+origin[1])-origin[2] for x, y in xy])
    points = np.column_stack((xy, heights))
    return points[np.isfinite(points).all(axis=1)]


def moved(pose, shift, yaw):
    rotation = np.asarray(pose["rotation"])
    right = rotation[0, :2]
    eye = np.array(pose["position"], dtype=float)
    eye[:2] += shift*right/np.linalg.norm(right)
    c, s = math.cos(yaw), math.sin(yaw)
    matrix = rotation @ np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]])
    return dict(position=eye.tolist(), rotation=matrix.tolist(), fov=pose["fov"])


def project(pose, points):
    xyz = (points-pose["position"]) @ np.asarray(pose["rotation"]).T
    depth = xyz[:, 2]
    focal = HEIGHT/(2*math.tan(pose["fov"]/2))
    return xyz[:, :2]*focal/np.maximum(depth[:, None], .5)+[WIDTH/2, HEIGHT/2], depth


def register(pose, points, boundary):
    if len(points) < 12 or len(boundary) < 30 or abs(pose["rotation"][0][2]) > .5:
        return None
    tree = cKDTree(boundary)
    uv, depth = project(pose, points)
    keep = ((depth >= 5) & (depth <= 32) & (tree.query(uv)[0] < 22)
            & (uv > 12).all(axis=1) & (uv < [WIDTH-12, HEIGHT-12]).all(axis=1))
    points, depth = points[keep], depth[keep]
    # Split whole depth bands, never using validation points in the optimizer.
    train = (depth//3).astype(int) % 2 == 0
    if min(train.sum(), (~train).sum()) < 6 or np.ptp(depth[train]) < 5:
        return None

    def residual(params, sample):
        uv, _ = project(moved(pose, *params), sample)
        return tree.query(uv)[0]

    fit = least_squares(lambda x: np.r_[residual(x, points[train]), x/[.18, .009]],
                        [0., 0.], bounds=([-.55, -.035], [.55, .035]),
                        loss="soft_l1", f_scale=3, max_nfev=45)
    if not fit.success:
        return None
    before, after = (residual(x, points) for x in ([0., 0.], fit.x))
    if any(np.mean(before[k]-after[k]) < .5 for k in (train, ~train)):
        return None
    return moved(pose, *fit.x), dict(lateralM=float(fit.x[0]), yawDeg=math.degrees(fit.x[1]),
        fitSamples=int(train.sum()), validationSamples=int((~train).sum()),
        beforePx=float(before[~train].mean()), afterPx=float(after[~train].mean()))


def propose(pose, points, labels, valid):
    # The model separates kerbs (2), road (13) and sidewalk (15).
    mask = (labels == 13) & valid
    edge = mask & ndimage.binary_dilation(np.isin(labels, [2, 15]) & valid, iterations=2)
    y, x = np.nonzero(edge)
    return register(pose, points, np.column_stack((x+.5, y+.5)))


def accept(before, after):
    return (before["status"] == after["status"] == "compared"
            and after["edgeF1"] > before["edgeF1"] and after["rgbMAE"] <= before["rgbMAE"])
