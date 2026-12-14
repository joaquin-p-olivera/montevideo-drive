"""Extract everything the Blender prototype needs from the real LiDAR sector.

Outputs (blender/scene/): blocks.json (footprints + measured heights + roof colors), trees.json
(tree tops from high vegetation), dtm.npy (terrain grid) and ortho.png (top-down RGB from points).
"""
import json
import logging
import os
import sys

import numpy as np
from PIL import Image
from rasterio import features
from rasterio.transform import from_origin
from scipy import ndimage
from shapely.geometry import shape, mapping

sys.path.insert(0, "/home/claude")
import lidar_analysis as la  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("prep")

LAZ = "/home/claude/data/LIDAR_MVD_2024_J-29-C-4-N-7.laz"
CENTER = (580250.0, 6138190.0)
HALF = 100.0
OUT = "/home/claude/blender/scene"
ORTHO_CELL = 0.25


def ortho_image(pts, sector):
    """Top-down RGB at ORTHO_CELL from the highest point per cell, gaps filled by nearest."""
    x0, y0, x1, y1 = sector
    n = int((x1 - x0) / ORTHO_CELL)
    m = (pts["x"] >= x0) & (pts["x"] < x1) & (pts["y"] >= y0) & (pts["y"] < y1) & ~np.isin(pts["cls"], la.NOISE_CLASSES)
    x, y, z, rgb = pts["x"][m], pts["y"][m], pts["z"][m], pts["rgb"][m]
    idx = ((y1 - y) / ORTHO_CELL).astype(int).clip(0, n - 1) * n + ((x - x0) / ORTHO_CELL).astype(int).clip(0, n - 1)
    order = np.argsort(z)  # later (higher) points overwrite lower ones
    img = np.zeros((n * n, 3), np.uint8)
    filled = np.zeros(n * n, bool)
    img[idx[order]] = (rgb[order] >> 8).astype(np.uint8)
    filled[idx] = True
    img = img.reshape(n, n, 3)
    nearest = ndimage.distance_transform_edt(~filled.reshape(n, n), return_distances=False, return_indices=True)
    img = img[tuple(nearest)]
    log.info("Ortho %dx%d, %.1f%% cells had points", n, n, 100 * filled.mean())
    return img


def blocks(rasters, origin, ortho):
    """LoD1.5 footprints as polygons with measured base/top heights and median roof color."""
    mask = ndimage.binary_opening(ndimage.binary_closing(rasters["building_hits"] > 0, iterations=1), iterations=1)
    ndsm = ndimage.median_filter(rasters["ndsm"], size=3)
    level = np.where(mask & (ndsm > 2.0), np.round(ndsm / la.STEP_HEIGHT).astype(np.int32), 0)
    x0, _, _, y1 = rasters["bounds"]
    tr = from_origin(x0 - origin[0], y1 - origin[1], la.CELL_SIZE, la.CELL_SIZE)
    scale = int(round(la.CELL_SIZE / ORTHO_CELL))
    out = []
    for lv in np.unique(level[level > 0]):
        lab, _ = ndimage.label(level == lv)
        for geom, val in features.shapes(lab.astype(np.int32), mask=lab > 0, transform=tr):
            poly = shape(geom).simplify(0.5)
            if poly.is_empty or poly.area < 8 or not poly.is_valid:
                continue
            region = lab == int(val)
            base = float(np.percentile(rasters["dtm_filled"][region], 10)) - origin[2]
            top = float(np.median(rasters["dtm_filled"][region] + ndsm[region])) - origin[2]
            if top - base < 2.0:
                continue
            rr, cc = np.nonzero(region)
            roof = np.median(ortho[(rr * scale).clip(0, ortho.shape[0] - 1), (cc * scale).clip(0, ortho.shape[1] - 1)], axis=0)
            for part in getattr(poly, "geoms", [poly]):
                out.append({"poly": mapping(part)["coordinates"], "base": round(base, 2), "top": round(top, 2),
                            "roof_rgb": [int(v) for v in roof], "area": round(part.area, 1)})
    log.info("Blocks: %d (tallest %.1f m)", len(out), max(b["top"] - b["base"] for b in out))
    return out


def trees(pts, rasters, origin, sector):
    """Tree tops = local maxima of the high-vegetation height raster; crown radius from canopy extent."""
    x0, y0, x1, y1 = sector
    cell = 1.0
    n = int((x1 - x0) / cell)
    m = (pts["x"] >= x0) & (pts["x"] < x1) & (pts["y"] >= y0) & (pts["y"] < y1) & np.isin(pts["cls"], [4, 5])
    x, y, z = pts["x"][m], pts["y"][m], pts["z"][m]
    idx = ((y1 - y) / cell).astype(int).clip(0, n - 1) * n + ((x - x0) / cell).astype(int).clip(0, n - 1)
    top = np.full(n * n, -np.inf)
    np.maximum.at(top, idx, z)
    top = top.reshape(n, n)
    dtm = ndimage.zoom(rasters["dtm_filled"], 0.5, order=1)[:n, :n]
    h = np.where(np.isfinite(top), top - dtm, 0)
    canopy = h > 3.0
    peaks = (h == ndimage.maximum_filter(h, size=5)) & canopy & (h > 4.0)
    dist = ndimage.distance_transform_edt(canopy)
    out = []
    for r, c in zip(*np.nonzero(peaks)):
        radius = float(np.clip(dist[r, c] * cell * 1.1, 1.2, 6.0))
        out.append({"x": round(x0 + (c + 0.5) * cell - origin[0], 2), "y": round(y1 - (r + 0.5) * cell - origin[1], 2),
                    "ground": round(float(dtm[r, c]) - origin[2], 2), "height": round(float(h[r, c]), 2), "radius": round(radius, 2)})
    log.info("Trees: %d (median height %.1f m)", len(out), np.median([t["height"] for t in out]))
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    sector = (CENTER[0] - HALF, CENTER[1] - HALF, CENTER[0] + HALF, CENTER[1] + HALF)
    meta, _ = la.read_header(LAZ)
    pts = la.load_points(LAZ)
    mask = (pts["x"] >= sector[0]) & (pts["x"] < sector[2]) & (pts["y"] >= sector[1]) & (pts["y"] < sector[3])
    rasters = la.rasterize(pts, meta, mask=mask, bounds=sector)
    origin = (CENTER[0], CENTER[1], float(np.nanmin(rasters["dtm_filled"])))

    ortho = ortho_image(pts, sector)
    Image.fromarray(ortho).save(os.path.join(OUT, "ortho.png"))
    dtm = ndimage.gaussian_filter(rasters["dtm_filled"], sigma=4)  # remove nearest-fill cliffs under buildings
    np.save(os.path.join(OUT, "dtm.npy"), (dtm - origin[2]).astype(np.float32))
    data = {"origin_epsg5382": origin, "size": 2 * HALF, "dtm_cell": la.CELL_SIZE,
            "blocks": blocks(rasters, origin, ortho), "trees": trees(pts, rasters, origin, sector)}
    with open(os.path.join(OUT, "scene.json"), "w") as f:
        json.dump(data, f)
    log.info("Scene written to %s", OUT)


if __name__ == "__main__":
    main()
