"""Facade colours measured in street photos (Mapillary), for the buildings the photos see.

The orthophoto only shows the roof parapet, which for most houses reads white or grey whatever the front looks like.
Street-level photos show the facade itself. For every photo (position, compass, and the reconstructed rotation and
camera parameters when Mapillary has them) each street-facing wall of every footprint within 45 m is projected
into the image; points on the wall between 1.8 m and 9 m above the ground are sampled where no other footprint
blocks the line of sight, and pixels that are foliage, sky, glare or deep shadow are dropped. A wall seen with
enough clean samples gives one colour per photo; a building's colour is the median over its walls and photos.

Only derived colours are written (reference/facade_colors.json); the photos stay out of the repository.

Usage: python3 facade_photos.py <photos dir with index.json and <set>/<id>.jpg> [--overlay <id>]
"""
import argparse
import colorsys
import json
import logging
from pathlib import Path

import geopandas as gpd
import numpy as np
from PIL import Image
from pyproj import Transformer
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree

import config

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("facade_photos")

MAX_DIST = 80.0
MAX_INCIDENCE = np.radians(78)
CAM_H = 1.45            # phone or dash camera above the road
MIN_SAMPLES = 8
DEFAULT_FOCAL = 0.80    # normalized by the long image side, typical of phones in landscape
OUT = Path(__file__).parent / "reference" / "facade_colors.json"


def rodrigues(r):
    r = np.asarray(r, dtype=float)
    th = np.linalg.norm(r)
    if th < 1e-9:
        return np.eye(3)
    k = r / th
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + np.sin(th) * K + (1 - np.cos(th)) * K @ K


class Camera:
    """Perspective camera in local metres (x east, y north, z up), OpenSfM conventions: camera x right, y down,
    z forward; image coordinates normalized by the long side."""

    def __init__(self, meta, origin, dtm, to_5382, w, h):
        lon, lat = meta["computed_geometry"]["coordinates"]
        ex, ny = to_5382.transform(lon, lat)
        self.c = np.array([ex - origin[0], ny - origin[1], 0.0])
        self.c[2] = dtm.at(self.c[0], self.c[1]) + CAM_H
        self.w, self.h = w, h
        params = meta.get("camera_parameters") or []
        self.f = float(params[0]) if params and meta.get("camera_type", "perspective") in ("perspective", "brown", "fisheye") \
            else DEFAULT_FOCAL
        self.k1 = float(params[1]) if len(params) > 1 else 0.0
        self.k2 = float(params[2]) if len(params) > 2 else 0.0
        rot = meta.get("computed_rotation")
        if rot:
            self.R = rodrigues(rot)
        else:
            a = np.radians(meta.get("computed_compass_angle") or 0.0)
            fwd = np.array([np.sin(a), np.cos(a), 0.0])
            right = np.array([np.cos(a), -np.sin(a), 0.0])
            self.R = np.array([right, [0.0, 0.0, -1.0], fwd])
        self.fwd = self.R[2]

    def project(self, pts):
        """(n, 3) local points -> (n, 2) pixels and a visibility mask."""
        p = (pts - self.c) @ self.R.T
        z = p[:, 2]
        ok = z > 0.5
        x, y = p[:, 0] / np.where(ok, z, 1), p[:, 1] / np.where(ok, z, 1)
        r2 = x * x + y * y
        d = 1 + self.k1 * r2 + self.k2 * r2 * r2
        s = max(self.w, self.h)
        u = self.f * d * x * s + self.w / 2
        v = self.f * d * y * s + self.h / 2
        ok &= (u >= 2) & (u < self.w - 2) & (v >= 2) & (v < self.h - 2) & (r2 < 1.2)
        return np.column_stack([u, v]), ok


class Dtm:
    def __init__(self, scene):
        self.z = np.load(config.WORK_DIR / "dtm.npy")
        self.cell = scene["cell"]
        self.w, self.h = scene["size"]

    def at(self, x, y):
        c = int(np.clip((x + self.w / 2) / self.cell, 0, self.z.shape[1] - 1))
        r = int(np.clip((self.h / 2 - y) / self.cell, 0, self.z.shape[0] - 1))
        return float(self.z[r, c])


def clean(px):
    """Mask of facade-like pixels: not foliage, sky, glare or deep shadow (sRGB 0..255)."""
    r, g, b = px[:, 0].astype(float), px[:, 1].astype(float), px[:, 2].astype(float)
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    mx, mn = np.max(px, axis=1).astype(float), np.min(px, axis=1).astype(float)
    sat = (mx - mn) / np.maximum(mx, 1)
    # foliage, including sunlit leaves that read yellow-green (r close to g, little blue)
    foliage = ((g > r + 6) & (g > b + 2) & (sat > 0.12)) | ((g > r - 14) & (g > b + 30) & (sat > 0.35) & (r < g + 25))
    sky = (b > r + 18) & (b > g + 4) & (lum > 120)
    return ~foliage & ~sky & (lum > 40) & (lum < 250)


def brick_fraction(q):
    """Share of samples that look like exposed brick (ladrillo visto): orange-red, fairly saturated, mid-dark."""
    r, g, b = q[:, 0], q[:, 1], q[:, 2]
    mx, mn = q.max(axis=1), q.min(axis=1)
    sat = (mx - mn) / np.maximum(mx, 1)
    return float(np.mean((r > g + 12) & (g >= b - 4) & (sat > 0.22) & (mx > 55) & (mx < 215)))


def dominant(q, k=3, iters=8):
    """Main colour of a wall: the largest of k colour clusters that is not dark (windows, shade)."""
    if len(q) < k * 3:
        return np.median(q, axis=0)
    lum = q @ np.array([0.2126, 0.7152, 0.0722])
    cent = q[np.argsort(lum)[np.linspace(0, len(q) - 1, k).astype(int)]].copy()
    for _ in range(iters):
        lab = np.argmin(((q[:, None, :] - cent[None]) ** 2).sum(axis=2), axis=1)
        for j in range(k):
            if (lab == j).any():
                cent[j] = q[lab == j].mean(axis=0)
    counts = np.bincount(lab, minlength=k).astype(float)
    counts[cent @ np.array([0.2126, 0.7152, 0.0722]) < 60] *= 0.3   # dark clusters are glass and shade
    return cent[int(np.argmax(counts))]


def walls(fp_local):
    """Exterior edges >= 3 m of every footprint, in pieces: (building idx, a, b, outward normal)."""
    out = []
    for i, poly in enumerate(fp_local):
        polys = getattr(poly, "geoms", [poly])
        for pg in polys:
            ring = np.array(pg.exterior.coords)
            ccw = pg.exterior.is_ccw
            for a, b in zip(ring[:-1], ring[1:]):
                e = b - a
                L = np.hypot(*e)
                if L < 3.0:
                    continue
                n = np.array([e[1], -e[0]]) / L if ccw else np.array([-e[1], e[0]]) / L
                # long walls (podiums, blocks) in pieces of at most 8 m, so each piece is judged where it is seen
                k = max(1, int(np.ceil(L / 8.0)))
                for j in range(k):
                    out.append((i, a + e * j / k, a + e * (j + 1) / k, n))
    return out


def sample_photo(cam, img, W, fp_local, heights, grounds, tree):
    """Per wall seen in this photo: median facade colour and the number of clean samples."""
    found = []
    c2 = cam.c[:2]
    idx, A, B, N = W
    # sky colour: the brightest rows at the top of the frame (overcast sky passes for white plaster otherwise)
    top_px = img[: img.shape[0] // 10, ::4].reshape(-1, 3).astype(float)
    top_lum = top_px @ np.array([0.2126, 0.7152, 0.0722])
    bright = top_px[top_lum >= np.percentile(top_lum, 60)]
    sky = np.median(bright, axis=0) if len(bright) > 20 and np.median(top_lum) > 110 else None
    mid = (A + B) / 2
    to_cam = c2 - mid
    d = np.hypot(to_cam[:, 0], to_cam[:, 1])
    cosi = np.einsum("ij,ij->i", to_cam, N) / np.maximum(d, 1e-6)
    ahead = (mid - c2) @ cam.fwd[:2] / np.maximum(d, 1e-6) > 0.3   # roughly inside the field of view
    cand = np.nonzero((d < MAX_DIST) & (d > 3.0) & (cosi > np.cos(MAX_INCIDENCE)) & ahead)[0]
    for k in cand:
        i, a, b, n = idx[k], A[k], B[k], N[k]
        z0 = grounds[i]
        # stay well below the roof line: the LiDAR height includes roofs set back from the front, and sky behind a
        # low house reads like white plaster
        tall = heights[i] >= 25.0
        # towers: their ground floors are shop glass and lobbies; the facade finish shows on the floors above
        bottom = z0 + (6.0 if tall else 1.8)
        top = min(z0 + heights[i] * 0.75, z0 + (30.0 if tall else 9.0))
        if top < bottom + 0.4:
            continue
        L = np.hypot(*(b - a))
        ts = np.linspace(0.1, 0.9, int(np.clip(L / 1.0, 3, 8)))
        zs = np.linspace(bottom, top, int(np.clip((top - bottom) / 0.7, 2, 8)))
        pts = []
        for t in ts:
            p2 = a + (b - a) * t + n * 0.05
            seg = LineString([c2, p2 + n * 0.25])
            # line of sight: a footprint in between hides the wall up to its own roof
            block = z0
            for j in tree.query(seg):
                if j != i and fp_local[j].intersects(seg):
                    block = max(block, grounds[j] + heights[j] + 0.3)
            pts.extend([p2[0], p2[1], z] for z in zs if z > block)
        if len(pts) < MIN_SAMPLES:
            continue
        uv, ok = cam.project(np.array(pts))
        uv = uv[ok]
        if len(uv) < MIN_SAMPLES:
            continue
        ui, vi = uv[:, 0].astype(int), uv[:, 1].astype(int)
        px = np.median(np.stack([img[np.clip(vi + dv, 0, img.shape[0] - 1), np.clip(ui + du, 0, img.shape[1] - 1)]
                                 for du in (-1, 0, 1) for dv in (-1, 0, 1)]), axis=0)
        m = clean(px)
        if sky is not None:
            m &= np.abs(px.astype(float) - sky).max(axis=1) > 28
        if m.sum() < MIN_SAMPLES or m.mean() < 0.45:
            continue
        q = px[m].astype(float)
        found.append((i, k, dominant(q), int(m.sum()), d[k], brick_fraction(q)))
    return found


def overlay(cam, img, wall_list, grounds, heights, path):
    """Debug picture: projected wall outlines over the photo."""
    from PIL import ImageDraw
    im = Image.fromarray(img)
    dr = ImageDraw.Draw(im)
    for i, a, b, n in wall_list:
        if np.hypot(*((a + b) / 2 - cam.c[:2])) > MAX_DIST:
            continue
        z0, z1 = grounds[i], grounds[i] + min(heights[i], 9.0)
        q = np.array([[*a, z0], [*b, z0], [*b, z1], [*a, z1], [*a, z0]])
        uv, ok = cam.project(q)
        for k in range(4):
            if ok[k] and ok[k + 1]:
                dr.line([tuple(uv[k]), tuple(uv[k + 1])], fill=(255, 0, 255), width=2)
    im.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("photos")
    ap.add_argument("--overlay", default=None, help="photo id: write /tmp/overlay_<id>.jpg and stop")
    args = ap.parse_args()
    root = Path(args.photos)
    index = json.loads((root / "index.json").read_text())
    scene = json.loads((config.WORK_DIR / "scene.json").read_text())
    origin = scene["origin_epsg5382"]
    dtm = Dtm(scene)
    to_5382 = Transformer.from_crs("EPSG:4326", config.CRS, always_xy=True)
    fps = gpd.read_file(config.WORK_DIR / "footprints.gpkg")
    from shapely import affinity
    fp_local = [affinity.translate(g, -origin[0], -origin[1]) for g in fps.geometry]
    tree = STRtree(fp_local)
    # ground: lowest DTM along the outline is closer to the street level than the centroid
    grounds = []
    for g in fp_local:
        ring = np.array((g if g.geom_type == "Polygon" else max(g.geoms, key=lambda q: q.area)).exterior.coords)
        grounds.append(min(dtm.at(x, y) for x, y in ring))
    heights = [float(h) if h == h else 3.0 for h in fps["h_median"]]
    wall_list = walls(fp_local)
    W = (np.array([w[0] for w in wall_list]), np.array([w[1] for w in wall_list]), np.array([w[2] for w in wall_list]),
         np.array([w[3] for w in wall_list]))
    log.info("%d footprints, %d wall pieces", len(fp_local), len(wall_list))
    # Exposure differs from photo to photo, so brightness is measured relative to the other walls of the same
    # photo (needs >= 3 walls); chromaticity (colour / luminance) is taken as seen. A building's tint is the median
    # chromaticity times a facade albedo scaled by its median relative brightness (the median wall: 0.78).
    per_building = {}
    n_photos = 0
    Y = np.array([0.2126, 0.7152, 0.0722])
    for set_name, metas in index.items():
        for meta in metas:
            path = root / set_name / f"{meta['id']}.jpg"
            if not path.exists() or args.overlay and meta["id"] != args.overlay:
                continue
            img = np.asarray(Image.open(path).convert("RGB"))
            cam = Camera(meta, origin, dtm, to_5382, img.shape[1], img.shape[0])
            if args.overlay:
                overlay(cam, img, wall_list, grounds, heights, f"/tmp/overlay_{meta['id']}.jpg")
                log.info("overlay written; rotation %s focal %.3f", bool(meta.get("computed_rotation")), cam.f)
                return
            n_photos += 1
            seen = sample_photo(cam, img, W, fp_local, heights, grounds, tree)
            # white balance: grey world over the photo's non-foliage, non-sky pixels (roads, walls, cars)
            sub = img[::8, ::8].reshape(-1, 3)
            sub = sub[clean(sub)].astype(float)
            wb = np.ones(3)
            if len(sub) > 200:
                mean = sub.mean(axis=0)
                wb = mean.mean() / np.maximum(mean, 1.0)
            seen = [(i, k, rgb * wb, n, d, bf) for i, k, rgb, n, d, bf in seen]
            lums = np.array([max(float(rgb @ Y), 1.0) for _, _, rgb, _, _, _ in seen])
            ref = float(np.median(lums)) if len(seen) >= 3 else None
            for (i, k, rgb, n, d, bf), lum in zip(seen, lums):
                per_building.setdefault(i, []).append((rgb / lum, None if ref is None else lum / ref, n, meta["id"], bf))
    out = []
    for i, views in sorted(per_building.items()):
        chroma = np.array([v[0] for v in views])
        rel = [v[1] for v in views if v[1] is not None]
        photos = {v[3] for v in views}
        if not rel:
            continue
        ch = np.median(chroma, axis=0)
        albedo = float(np.clip(0.78 * np.median(rel), 0.22, 0.93))
        rgb = np.clip(ch * albedo, 0, 1)
        spread = float(np.median(np.abs(chroma - ch)))
        c = fp_local[i].centroid
        pad = fps["padron"].iloc[i]
        out.append({"footprint": int(i), "padron": int(pad) if pad == pad else None, "x": round(c.x, 1), "y": round(c.y, 1),
                    "rgb": [round(float(v), 3) for v in rgb], "photos": len(photos), "samples": int(sum(v[2] for v in views)),
                    "spread": round(spread, 3), "rel": round(float(np.median(rel)), 2),
                    "brick": round(float(np.median([v[4] for v in views])), 2),
                    # views where a third of the wall reads as brick: robust to the views that miss the wall
                    "brick_views": int(sum(v[4] >= 0.33 for v in views))})
    OUT.write_text(json.dumps({"_doc": "Facade colours (sRGB 0..1) measured in Mapillary street photos by facade_photos.py",
                               "buildings": out}, indent=0))
    log.info("%d photos, %d buildings with a measured facade colour -> %s", n_photos, len(out), OUT)


if __name__ == "__main__":
    main()
