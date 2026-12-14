"""Check every prop against the 2024 LiDAR and the street polygon before it reaches the viewer.

Trees: the municipal inventory and the LiDAR tree tops are both measured against a canopy height model (CHM) built
from the vegetation returns. A listed tree with no canopy above it in 2024 is dropped, every tree gets the height and
crown size the LiDAR shows, crowns that overlap a bigger one are merged into it (one big tree was being drawn as
several), and no trunk stands on the roadway: trunks just inside the street polygon move to the curb, the rest
(peaks of crowns overhanging the street) are dropped.

Lamps and bus stops inside the roadway move onto the sidewalk; containers stay (they sit in the parking lane).

Input: work/instances.json (area step). Output: work/instances_refined.json, read by export_web.py.
"""
import json
import logging

import geopandas as gpd
import laspy
import numpy as np
from scipy import ndimage
from shapely.geometry import Point
from shapely.ops import nearest_points

import config

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("refine_props")

CELL = 0.5                 # CHM resolution (m)
VEG_CLASSES = [3, 4, 5]    # low / medium / high vegetation
MIN_TREE_H = 2.0           # below this there is no tree to draw
MAX_TREE_H = 22.0
TRUNK_CLEARANCE = 0.7      # trunk distance from the curb when moved off the roadway (m)
MAX_TRUNK_SHIFT = 3.0      # trunks further inside the street than this are crown peaks, not trunks
STOP_SETBACK = 1.6         # bus shelter centre from the curb (m)
LAMP_SETBACK = 0.5


def canopy_height_model(origin):
    """Max vegetation height above ground per 0.5 m cell, on the area grid."""
    las = laspy.read(config.WORK_DIR / "demo.laz")
    x0, y0, x1, y1 = config.BBOX
    nx, ny = int((x1 - x0) / CELL), int((y1 - y0) / CELL)
    x, y, z = np.asarray(las.x), np.asarray(las.y), np.asarray(las.z)
    m = np.isin(np.asarray(las.classification), VEG_CLASSES) & (x >= x0) & (x < x1) & (y >= y0) & (y < y1)
    col = ((x[m] - x0) / CELL).astype(int).clip(0, nx - 1)
    row = ((y1 - y[m]) / CELL).astype(int).clip(0, ny - 1)
    top = np.full(ny * nx, -np.inf)
    np.maximum.at(top, row * nx + col, z[m])
    top = top.reshape(ny, nx)
    dtm = np.load(config.WORK_DIR / "dtm.npy") + origin[2]  # local -> absolute heights
    if dtm.shape != top.shape:
        dtm = ndimage.zoom(dtm, (ny / dtm.shape[0], nx / dtm.shape[1]), order=1)
    chm = np.where(np.isfinite(top), top - dtm, 0.0)
    chm = ndimage.grey_closing(np.clip(chm, 0, 40), size=3)  # fill gaps between returns inside a crown
    log.info("CHM %dx%d, %.1f%% of cells with canopy > 2 m", nx, ny, 100 * float((chm > 2).mean()))
    return chm


def cell_of(x, y):
    x0, _, _, y1 = config.BBOX
    return int((y1 - y) / CELL), int((x - x0) / CELL)


def crown_at(chm, x, y, search=2.5):
    """Highest canopy within `search` m of a point and the crown radius around that top (canopy above 45% of it)."""
    r0, c0 = cell_of(x, y)
    k = int(search / CELL)
    ra, ca = max(r0 - k, 0), max(c0 - k, 0)
    win = chm[ra:r0 + k + 1, ca:c0 + k + 1]
    if win.size == 0:
        return 0.0, 0.0
    tr, tc = np.unravel_index(np.argmax(win), win.shape)
    tr, tc = tr + ra, tc + ca
    h = float(chm[tr, tc])
    if h < MIN_TREE_H:
        return h, 0.0
    kk = int(8 / CELL)
    rb, cb = max(tr - kk, 0), max(tc - kk, 0)
    big = chm[rb:tr + kk + 1, cb:tc + kk + 1]
    lab, _ = ndimage.label(big > 0.45 * h)
    area = float((lab == lab[tr - rb, tc - cb]).sum()) * CELL * CELL
    return h, float(np.sqrt(area / np.pi))


def push_out(pt, road, inner, clearance):
    """Nearest point just outside the roadway (None if the point is deep inside it)."""
    if not inner.contains(pt):
        return pt
    edge = road.boundary
    q = nearest_points(edge, pt)[0]
    if q.distance(pt) > MAX_TRUNK_SHIFT and clearance == TRUNK_CLEARANCE:
        return None
    v = np.array([q.x - pt.x, q.y - pt.y])
    n = np.linalg.norm(v)
    if n < 1e-6:
        return None
    out = Point(q.x + v[0] / n * clearance, q.y + v[1] / n * clearance)
    return out if not road.contains(out) else None


def main():
    scene = json.loads((config.WORK_DIR / "scene.json").read_text())
    origin = scene["origin_epsg5382"]
    items = json.loads((config.WORK_DIR / "instances.json").read_text())
    road = gpd.read_file(config.WORK_DIR / "road.geojson").geometry.union_all()
    road = road.buffer(0)  # only the areal part
    inner = road.buffer(-0.3)
    chm = canopy_height_model(origin)
    dtm = np.load(config.WORK_DIR / "dtm.npy")

    def z_at(x, y):
        r, c = cell_of(x, y)
        return float(dtm[min(max(r, 0), dtm.shape[0] - 1), min(max(c, 0), dtm.shape[1] - 1)])

    stats = {"no_canopy": 0, "trunk_moved": 0, "trunk_on_road": 0, "merged": 0, "moved_lamps": 0, "moved_stops": 0}
    # palms: the IM palm inventory (alive ones), height from the canopy model
    palm_src = gpd.read_file(config.WFS_DIR / "ssmm_palmeras_mvd_Publico.geojson").set_crs(config.CRS, allow_override=True)
    species_ids = {"Washingtonia robusta": 0, "Phoenix canariensis": 1, "Trachycarpus fortunei": 2,
                   "Syagrus romanzoffiana": 3, "Butia odorata": 4}
    palms = []
    x0, y0, x1, y1 = config.BBOX
    for _, r in palm_src.iterrows():
        p = r.geometry
        if p is None or str(r.get("Sintomas_M")) in ("Muerta", "Retirada") or not (x0 < p.x < x1 and y0 < p.y < y1):
            continue
        sp = species_ids.get(r.get("Especie_d"), 1)
        h, _ = crown_at(chm, p.x, p.y, search=1.5)
        default_h = (14.0, 9.0, 5.0, 9.0, 4.0)[sp]
        h = float(np.clip(h if h >= 2.5 else default_h, 2.5, 22.0))
        q = push_out(p, road, inner, TRUNK_CLEARANCE) or p
        palms.append({"type": "palm", "kind": r.get("Especie_d"), "species": sp, "x": q.x, "y": q.y, "height": round(h, 1),
                      "z": round(z_at(q.x, q.y), 2)})
    palm_xy = np.array([[pp["x"], pp["y"]] for pp in palms]) if palms else np.zeros((0, 2))
    stats["palms"] = len(palms)
    stats["trees_at_palms"] = 0

    trees, others = [], []
    for it in items:
        x, y = it["x"] + origin[0], it["y"] + origin[1]
        if it["type"] != "tree":
            if it["type"] in ("lamp", "bus_stop"):
                p = push_out(Point(x, y), road, inner, STOP_SETBACK if it["type"] == "bus_stop" else LAMP_SETBACK)
                if p is not None and (p.x, p.y) != (x, y):
                    stats["moved_lamps" if it["type"] == "lamp" else "moved_stops"] += 1
                    it = dict(it, x=round(p.x - origin[0], 2), y=round(p.y - origin[1], 2), z=round(z_at(p.x, p.y), 2))
            others.append(it)
            continue
        if len(palm_xy) and np.min(np.hypot(palm_xy[:, 0] - x, palm_xy[:, 1] - y)) < 3.5:
            stats["trees_at_palms"] += 1  # the LiDAR top or the inventory point is the palm itself
            continue
        h, rad = crown_at(chm, x, y)
        if h < MIN_TREE_H or rad < 0.6:
            stats["no_canopy"] += 1
            continue
        p = push_out(Point(x, y), road, inner, TRUNK_CLEARANCE)
        if p is None:
            stats["trunk_on_road"] += 1
            continue
        if (p.x, p.y) != (x, y):
            stats["trunk_moved"] += 1
        h = min(h, MAX_TREE_H)
        rad = float(np.clip(rad, 0.8, min(0.45 * h + 0.8, 7.0)))
        trees.append(dict(it, x=p.x, y=p.y, height=round(h, 1), radius=round(rad, 1)))

    # one crown, one tree: biggest first, drop smaller ones whose trunk falls well inside a kept crown
    trees.sort(key=lambda t: (t["source"] != "municipal", -t["radius"]))
    kept = []
    grid = {}
    for t in trees:
        gx, gy = int(t["x"] // 10), int(t["y"] // 10)
        near = [k for i in (-1, 0, 1) for j in (-1, 0, 1) for k in grid.get((gx + i, gy + j), [])]
        if any(np.hypot(t["x"] - k["x"], t["y"] - k["y"]) < 0.6 * max(k["radius"], t["radius"]) + 0.5 for k in near):
            stats["merged"] += 1
            continue
        kept.append(t)
        grid.setdefault((gx, gy), []).append(t)
    for t in kept:
        t["z"] = round(z_at(t["x"], t["y"]), 2)
        t["x"], t["y"] = round(t["x"] - origin[0], 2), round(t["y"] - origin[1], 2)
    for pp in palms:
        pp["x"], pp["y"] = round(pp["x"] - origin[0], 2), round(pp["y"] - origin[1], 2)
    out = kept + others + palms
    (config.WORK_DIR / "instances_refined.json").write_text(json.dumps(out))
    src = {s: sum(1 for t in kept if t["source"] == s) for s in ("municipal", "lidar")}
    log.info("trees %d -> %d %s; %s", sum(1 for i in items if i["type"] == "tree"), len(kept), src, stats)


if __name__ == "__main__":
    main()
