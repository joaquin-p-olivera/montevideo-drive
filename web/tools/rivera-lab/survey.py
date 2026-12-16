"""Offline Rivera lab. Keep both inputs and intermediate rasters out of git."""
import argparse
import json
import logging
import math
from pathlib import Path

import cv2 as cv
import numpy as np

FIRST = '1250491820011044'
SECOND = '1632134304603562'
# Inside the right-hand display only. The left-hand bay contains a person.
CORNERS = [[1708, 532], [2034, 444], [2034, 1022], [1708, 978]]


def rectify(frame):
    if frame.shape[:2] != (1542, 2048):
        raise ValueError("Expected the 2048 x 1542 preview for " + SECOND)
    h = cv.getPerspectiveTransform(np.float32(CORNERS),
                                    np.float32([[0, 0], [383, 0], [383, 319], [0, 319]]))
    return cv.warpPerspective(frame, h, (384, 320), flags=cv.INTER_CUBIC)


def matches(a, b):
    sift = cv.SIFT_create(nfeatures=9000)
    points, desc = zip(*(sift.detectAndCompute(cv.cvtColor(im, cv.COLOR_BGR2GRAY), None)
                          for im in (a, b)))
    def ratio(x, y):
        return {(m.queryIdx, m.trainIdx) for m, n in cv.BFMatcher().knnMatch(x, y, k=2)
                if m.distance < .75*n.distance}
    pairs = sorted(ratio(*desc) & {(j, i) for i, j in ratio(*desc[::-1])})
    pairs = np.unique([[points[0][i].pt, points[1][j].pt] for i, j in pairs], axis=0)
    if len(pairs) < 12:
        raise ValueError("Too few independent matches")
    return pairs[:, 0].copy(), pairs[:, 1].copy()


def stereo(a, b, f, baseline, region, target):
    # The scale comes from the computed GPS baseline, not a known focal
    # length. Report sensitivity to the intrinsics instead of exporting a mesh.
    k = np.array([[f, 0., 1024], [0., f, 771], [0., 0., 1.]])
    e, mask = cv.findEssentialMat(a, b, k, cv.RANSAC, .999, 1.4)
    _, r, t, mask = cv.recoverPose(e, a, b, k, mask=mask)
    p = k @ np.eye(3, 4)
    q = k @ np.column_stack([r, t])
    xyz = cv.triangulatePoints(p, q, a.T, b.T).T
    xyz /= np.where(abs(xyz[:, 3:]) > 1e-9, xyz[:, 3:], 1e-9)
    def error(proj, uv):
        x = xyz @ proj.T
        return np.linalg.norm(x[:, :2]/x[:, 2:] - uv, axis=1)
    residual = np.maximum(error(p, a), error(q, b))
    center = (-r.T @ t).ravel()
    rays = xyz[:, :3]
    cosine = (rays*(rays-center)).sum(1)/(np.linalg.norm(rays,axis=1)*np.linalg.norm(rays-center,axis=1))
    keep = (mask.ravel() > 0) & (residual < 2) & (cosine < math.cos(math.radians(2)))
    inside = keep & region
    cloud = rays[inside]*baseline
    if f == 1350:
        # Store only positions and coordinates. No photographic pixels.
        np.savetxt(target, np.column_stack((a[inside], b[inside], cloud)), delimiter=',',
                   fmt='%.3f', header='u1,v1,u2,v2,x,y,z')
    return dict(focal_px=f, matches=len(a), retained=int(keep.sum()), facade_region=len(cloud),
                median_error_px=round(float(np.median(residual[keep])), 3) if keep.any() else None,
                median_region_depth_m=round(float(np.median(cloud[:, 2])), 2) if len(cloud) else None)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('gallery', type=Path, help='Directory of 2048px frames named by image ID')
    parser.add_argument('output', type=Path, help='Private working directory outside the repository')
    args = parser.parse_args()
    cv.setNumThreads(2)
    args.output.mkdir(exist_ok=True, parents=True)
    trials = {}
    # EPSG:5382 camera centres, relative to the project origin.
    for name, source, dest, delta in [
        ('shop', FIRST, SECOND, (8.9671, 3.4401)),
        ('tower', '1098874186300356', '1413783827577848', (12.0791, 7.5215)),
    ]:
        images = [cv.imread(str(args.gallery / (key+'.jpg'))) for key in (source, dest)]
        if any(im is None or im.shape[:2] != (1542, 2048) for im in images):
            parser.error('Original 2048px frames required')
        u, v = matches(*images)
        x, y = v.T
        if name == 'shop':
            patch = rectify(images[1])
            if not cv.imwrite(str(args.output / 'display.png'), patch):
                raise IOError('Could not save local rectification')
            region = (x >= 1250) & ((y < 710) | (x >= 1708)) & (y < 990)
        else:
            # Right-hand block above the traffic, excluding sky and trees.
            region = (x > 1170) & (x < 1680) & (y > 170) & (y < 720)
        trials[name] = [stereo(u, v, f, math.hypot(*delta), region, args.output/(name+'.csv'))
                        for f in (1100, 1350, 1600)]
        logging.info('%s sensitivity %s', name, trials[name])
    (args.output/'stereo.json').write_text(json.dumps(trials, indent=2)+'\n')


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    main()
