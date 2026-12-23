"""Measure paint candidates on georeferenced RGB samples, in metres in EPSG:5382."""
from dataclasses import dataclass
import hashlib
import math

import numpy as np
import shapely as geo

from regional_world import require

STEP = .25


@dataclass
class Ortho:
    bounds: tuple
    rgb: np.ndarray
    source: str
    valid: np.ndarray | None = None

    def sample(self, xy):
        west, south, east, north = self.bounds
        rows, cols = self.rgb.shape[:2]
        x = np.floor((xy[..., 0]-west)*cols/(east-west)).astype(int)
        y = np.floor((north-xy[..., 1])*rows/(north-south)).astype(int)
        ok = (x >= 0) & (y >= 0) & (x < cols) & (y < rows)
        if self.valid is not None:
            ok[ok] = self.valid[y[ok], x[ok]]
        rgb = np.zeros((*ok.shape, 3), dtype=float)
        rgb[ok] = self.rgb[y[ok], x[ok]]
        return rgb, ok


def cloud_ortho(path):
    """Retain the highest non-noise RGB return per pixel in one regional context."""
    import laspy
    from scipy.ndimage import distance_transform_edt
    with laspy.open(path) as src:
        crs = src.header.parse_crs()
        require(crs is not None and crs.to_epsg() == 5382, "Expected EPSG:5382 context")
        west, south = np.floor(src.header.mins[:2]-STEP)
        east, north = np.ceil(src.header.maxs[:2] + STEP)
        cols, rows = int((east-west)/STEP), int((north-south)/STEP)
        require(0 < cols*rows <= 24_000_000, "Use a regional context, not a city-wide raster")
        pixels = np.zeros(rows*cols, np.uint64)
        for points in src.chunk_iterator(500_000):
            valid = ~np.isin(points.classification, [7, 18, 105, 120]) & ~np.asarray(points.withheld, bool)
            x = np.floor((np.asarray(points.x)[valid]-west)/STEP).astype(int)
            y = np.floor((north-np.asarray(points.y)[valid])/STEP).astype(int)
            # Sort signed LAS heights before RGB to break equal-height ties deterministically.
            packed = (points.Z[valid].astype(np.int64)+2**31+1).astype(np.uint64)
            for channel in (points.red, points.green, points.blue):
                packed = (packed << 8) | (channel[valid] >> 8)
            np.maximum.at(pixels, y*cols+x, packed)
    pixels = pixels.reshape(rows, cols)
    missing = pixels == 0
    require(not missing.all(), "No usable RGB returns")
    # Fill a single adjacent sample, never large holes in acquisition coverage.
    dist, near = distance_transform_edt(missing, return_indices=True)
    nearest = pixels[tuple(near)]
    rgb = np.stack([(nearest >> shift).astype(np.uint8) for shift in (16, 8, 0)], axis=2)
    with path.open("rb") as stream:
        key = hashlib.file_digest(stream, "sha256").hexdigest()
    return Ortho((west, south, east, north), rgb, key, dist <= 1.5)


def runs(mask):
    padded = np.r_[False, mask, False].astype(int)
    return list(zip(np.flatnonzero(np.diff(padded) == 1), np.flatnonzero(np.diff(padded) == -1)))


def stripe_centers(mask, width):
    return [float((a+b-1)/2) for a, b in runs(mask) if (b-a)*STEP <= width]


def regular_stripes(peaks):
    for i in range(len(peaks)-3):
        gaps = np.diff(peaks[i:i+4])*STEP
        if min(gaps) >= .65 and max(gaps) <= 1.65 and np.ptp(gaps) <= .5:
            return True
    return False


def zebra_paths(white, xy, road):
    """Keep a regular sequence of measured stripe cores, never extrapolate their ends."""
    best = []
    center = white.shape[1]//2
    for mid in range(center-8, center+9, 2):
        window = slice(mid-4, mid+5)
        bands = []
        for a, b in runs(white[:, window].mean(axis=1) >= .55):
            if (b-a)*STEP > .8:
                continue
            # Require a continuous bright core in an actual sampled column.
            length, col, start, end = max(
                ((j-i, k, i, j) for k in range(a, b)
                 for i, j in runs(white[k, window])), default=(0, 0, 0, 0))
            if length < 5:
                continue
            path = xy[col, [window.start+start, window.start+end-1]]
            if road.covers(geo.LineString(path)):
                bands.append(((a+b-1)*STEP/2, path.round(3).tolist()))
        for i in range(len(bands)-3):
            gaps = []
            for j in range(i+1, len(bands)):
                gaps.append(bands[j][0]-bands[j-1][0])
                if min(gaps) < .65 or max(gaps) > 1.65 or max(gaps)-min(gaps) > .5:
                    break
                if j-i >= 3 and j-i+1 > len(best):
                    best = [path for _, path in bands[i:j+1]]
    return best


def scan(image, road, center, axis, half, *, along=False):
    """Sample in a local frame. Axis runs across the street for a crossing probe."""
    u = np.array(axis, dtype=float)
    u /= np.linalg.norm(u)
    v = np.array([-u[1], u[0]])
    x = np.arange(-half, half+.01, STEP)
    y = np.arange(-6., 6.01, STEP)
    xy = np.asarray(center) + x[:, None, None]*u + y[None, :, None]*v
    rgb, covered = image.sample(xy)
    paved = geo.contains_xy(road, xy[..., 0], xy[..., 1])
    valid = paved & covered
    if valid.sum() < 100 or valid.sum() < .85*paved.sum():
        return dict(status="insufficient-coverage", lines=[])
    base = np.median(rgb[valid].mean(axis=-1))
    r, g, b = rgb.transpose(2, 0, 1)
    white = valid & (rgb.mean(axis=2) > base+36) & (np.ptp(rgb, axis=2) < 50)
    yellow = valid & (r > base+18) & (r-b > 50) & (g-b > 23)
    result = dict(status="sampled", lines=[])
    if not along:
        # Zebra stripes run across the pedestrian path. Seek repeated bands
        # spanning a common 2 m window, allowing a modest center offset.
        for offset in range(-8, 9, 2):
            region = white[:, abs(y-offset*STEP) <= 1]
            peaks = stripe_centers(region.mean(axis=1) >= .55, .8)
            if regular_stripes(peaks):
                result.update(zebraCandidate=True, stripeCount=len(peaks),
                              stripePathsXY=zebra_paths(white, xy, road))
                break
    for color, mask in (("white", white), ("yellow", yellow)):
        lit = mask.sum(axis=0)
        support = valid.sum(axis=0)
        # Reject broad bright patches and short fragments such as car roofs.
        threshold = .56 if along else .32
        hits = (lit >= (5 if along else 2.25)/STEP) & (lit >= support*threshold)
        for a, b in runs(hits):
            if (b-a)*STEP > .75:
                continue
            i = a + int(np.argmax(lit[a:b]))
            bright = np.flatnonzero(mask[:, i])
            lo, hi = bright[0], bright[-1]
            if not paved[lo:hi+1, i].all() or not covered[lo:hi+1, i].all():
                continue
            path = xy[[lo, hi], i]
            if not road.covers(geo.LineString(path)):
                continue
            profile = "".join("1" if lit else "0" for lit in mask[lo:hi+1, i])
            result["lines"].append(dict(color=color, pathXY=path.round(3).tolist(), profile=profile,
                                        supportM=round(float(lit[i])*STEP, 2)))
    return result


def longitudinal(image, road, line):
    """Probe near-straight windows only. Paint is not a legal lane count."""
    found = []
    for start in np.arange(0, line.length-9, 12):
        a, b = (np.array(line.interpolate(s).coords[0]) for s in (start, min(start+12, line.length)))
        length = math.dist(a, b)
        mid = line.interpolate((start+min(start+12, line.length))/2)
        if length < 8 or mid.distance(geo.Point((a+b)/2)) > .25:
            continue
        found.extend(scan(image, road, (a+b)/2, b-a, length/2, along=True)["lines"])
    return found
