"""Front yards of houses: fences, gates, hedges and garage doors where the data shows them.

For every parcel holding a house (facades.py style "house"):
  - the parcel's street frontage is the part of its boundary along the sidewalk (IM "aceras");
  - where the house stands back from that line (front yard / retiro), a front fence runs along it: a low wall
    with a railing on top, or a hedge when the orthophoto shows greenery along the inside of the line;
  - a driveway is a strip of paving running from the line to the facade (orthophoto: grey, not green, at
    least 2.4 m wide and 4.5 m deep): it gets a vehicle gate in the fence and a garage door on the facade;
  - the house's street door (IM access point) gets a pedestrian gate in front of it.

Output: work/houses.json with fence pieces, gates and garage doors in local coordinates.
"""
import colorsys
import json
import logging

import geopandas as gpd
import numpy as np
from PIL import Image
from shapely.geometry import LineString, MultiPoint, Point, Polygon
from shapely.ops import unary_union
from shapely.strtree import STRtree

import config

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("houses")

STEP = 0.5            # sampling along the frontage (m)
MIN_SETBACK = 1.0     # facade further than this from the line -> front yard with a fence
DRIVE_W = 2.4         # minimum driveway width (m)
DRIVE_DEPTH = 4.5


def load(name):
    return gpd.read_file(config.WFS_DIR / f"{name}.geojson").set_crs(config.CRS, allow_override=True)


class Ortho:
    def __init__(self):
        self.img = np.asarray(Image.open(config.WORK_DIR / "ortho.png").convert("RGB")).astype(np.float32) / 255
        x0, y0, x1, y1 = config.BBOX
        self.x0, self.y1, self.res = x0, y1, (x1 - x0) / self.img.shape[1]

    def rgb(self, pts):
        pts = np.asarray(pts)
        c = np.clip(((pts[:, 0] - self.x0) / self.res).astype(int), 0, self.img.shape[1] - 1)
        r = np.clip(((self.y1 - pts[:, 1]) / self.res).astype(int), 0, self.img.shape[0] - 1)
        return self.img[r, c]


def is_green(rgb):
    return (rgb[:, 1] > rgb[:, 0] + 0.015) & (rgb[:, 1] > rgb[:, 2] + 0.015)


def is_paved(rgb):
    mx, mn = rgb.max(axis=1), rgb.min(axis=1)
    lum = rgb.mean(axis=1)
    return (mx - mn < 0.12) & (lum > 0.28) & (lum < 0.85) & ~is_green(rgb)


def runs(mask):
    out, start = [], None
    for i, m in enumerate(list(mask) + [False]):
        if m and start is None:
            start = i
        elif not m and start is not None:
            out.append((start, i))
            start = None
    return out


def main():
    lod = json.loads((config.WORK_DIR / "buildings_lod22.json").read_text())
    origin = lod["origin_epsg5382"]
    fac = json.loads((config.WORK_DIR / "facades.json").read_text())
    styles = fac["buildings"]
    dtm = np.load(config.WORK_DIR / "dtm.npy")
    x0, y0, x1, y1 = config.BBOX
    cell = 0.5

    def z_at(x, y):
        r = int((y1 - y) / cell)
        c = int((x - x0) / cell)
        return float(dtm[min(max(r, 0), dtm.shape[0] - 1), min(max(c, 0), dtm.shape[1] - 1)])

    # building outlines in EPSG:5382
    outlines, bpad = [], []
    for i, b in enumerate(lod["buildings"]):
        v, f, m = np.array(b["v"]), np.array(b["f"]), np.array(b["m"])
        roof = [Polygon(v[t][:, :2] + origin[:2]) for t in f[m == 1]]
        roof = [r for r in roof if r.is_valid and r.area > 0.01]
        outlines.append(unary_union([r.buffer(0.02) for r in roof]) if roof else
                        MultiPoint(v[:, :2] + origin[:2]).convex_hull)
        bpad.append(styles[i]["padron"])
    otree = STRtree(outlines)
    walks = unary_union(list(load("cb_v_sig_aceras").geometry) + list(load("cb_AceraRambla").geometry))
    walk_tree = walks.buffer(1.2)
    parcels = load("cb_v_mdg_parcelas_citim")
    ortho = Ortho()
    doors = [d for d in fac["doors"] if styles[d["b"]]["style"] == "house"]
    door_pts = [Point(d["x"] + origin[0], d["y"] + origin[1]) for d in doors]
    dtree = STRtree(door_pts) if door_pts else None

    pieces, gates, garages = [], [], []
    stats = {"parcels": 0, "fenced_m": 0.0, "hedge_m": 0.0, "driveways": 0, "gates": 0}
    for _, pr in parcels.iterrows():
        poly = pr.geometry
        if poly is None or poly.is_empty:
            continue
        poly = max(getattr(poly, "geoms", [poly]), key=lambda g: g.area)
        idx = [i for i in otree.query(poly) if outlines[i].intersects(poly)
               and outlines[i].intersection(poly).area > 0.5 * outlines[i].area]   # buildings of this parcel
        houses = [i for i in idx if styles[i]["style"] == "house"]
        if not houses or len(houses) != len(idx):
            continue  # only plain house parcels
        bld = unary_union([outlines[i] for i in houses])
        main_b = max(houses, key=lambda i: outlines[i].area)
        col = styles[main_b]["color"]
        hsh = (int(pr["padron"]) * 2654435761) % 1000 / 1000.0
        ring = list(poly.exterior.coords)
        # inward direction: toward the parcel's interior
        for a, b in zip(ring[:-1], ring[1:]):
            seg = LineString([a, b])
            if seg.length < 1.5 or not walk_tree.contains(seg.interpolate(0.5, normalized=True)):
                continue
            stats["parcels"] += 1
            d = np.array(b) - np.array(a)
            L = np.linalg.norm(d)
            t = d / L
            n = np.array([-t[1], t[0]])
            mid = (np.array(a) + np.array(b)) / 2
            if not poly.contains(Point(*(mid + n * 0.6))):
                n = -n
            ss = np.arange(STEP / 2, L, STEP)
            pts = np.array(a) + np.outer(ss, t)
            setback = np.array([min(Point(*p).distance(bld), 30.0) if not bld.contains(Point(*(p + n * 0.3))) else 0.0
                                for p in pts])
            # how far the yard reaches straight in before hitting the house (ray, 0.5 m steps)
            depth = np.zeros(len(pts))
            for k, p in enumerate(pts):
                for dd in np.arange(0.5, 15.0, 0.5):
                    q = p + n * dd
                    if bld.contains(Point(*q)) or not poly.contains(Point(*q)):
                        break
                    depth[k] = dd
            yard = setback >= MIN_SETBACK
            for r0, r1 in runs(yard):
                if (r1 - r0) * STEP < 1.5:
                    continue
                seg_pts = pts[r0:r1]
                # hedge or wall: greenery just inside the line
                inside = seg_pts + n * 0.6
                green = float(is_green(ortho.rgb(inside)).mean())
                kind = 2 if green > 0.75 else (0 if hsh < 0.6 else 1)  # 0 wall + railing, 1 high railing, 2 hedge
                # driveway: paved strip from the line to the facade
                paved = np.zeros(r1 - r0, bool)
                for k in range(r0, r1):
                    if depth[k] >= DRIVE_DEPTH:
                        ray = pts[k] + np.outer(np.arange(0.5, min(depth[k], 8.0), 0.5), n)
                        paved[k - r0] = is_paved(ortho.rgb(ray)).mean() > 0.7
                drive = None
                for q0, q1 in runs(paved):
                    if (q1 - q0) * STEP >= DRIVE_W:
                        drive = (q0, min(q1, q0 + int(3.2 / STEP)))
                        break
                # fence pieces between gates
                cuts = []
                if drive:
                    s0, s1 = ss[r0 + drive[0]] - STEP / 2, ss[r0 + drive[1] - 1] + STEP / 2
                    cuts.append((s0, s1, "drive"))
                    stats["driveways"] += 1
                    k_mid = r0 + (drive[0] + drive[1]) // 2
                    fp = pts[k_mid] + n * depth[k_mid]
                    garages.append([round(fp[0] - origin[0], 2), round(fp[1] - origin[1], 2), round(z_at(*fp), 2),
                                    round(float(np.arctan2(-n[0], n[1])), 3), round(min(s1 - s0, 3.0), 2)])
                if dtree is not None:
                    for di in dtree.query(LineString(seg_pts).buffer(15)):
                        dp = np.array([door_pts[di].x, door_pts[di].y])
                        s_ = float(np.dot(dp - np.array(a), t))
                        if ss[r0] <= s_ <= ss[r1 - 1] and not any(c0 - 0.6 <= s_ <= c1 + 0.6 for c0, c1, _ in cuts):
                            cuts.append((s_ - 0.5, s_ + 0.5, "door"))
                cuts.sort()
                start = ss[r0] - STEP / 2
                end = ss[r1 - 1] + STEP / 2
                bounds = []
                cur = start
                for c0, c1, ck in cuts:
                    c0, c1 = max(c0, start), min(c1, end)
                    if c0 - cur > 0.3:
                        bounds.append((cur, c0))
                    p0 = np.array(a) + t * c0
                    p1 = np.array(a) + t * c1
                    gm = (p0 + p1) / 2
                    gates.append([round(gm[0] - origin[0], 2), round(gm[1] - origin[1], 2), round(z_at(*gm), 2),
                                  round(float(np.arctan2(-n[0], n[1])), 3), round(c1 - c0, 2), 1 if ck == "drive" else 0])
                    stats["gates"] += 1
                    cur = c1
                if end - cur > 0.3:
                    bounds.append((cur, end))
                for c0, c1 in bounds:
                    p0 = np.array(a) + t * c0
                    p1 = np.array(a) + t * c1
                    pieces.append([round(p0[0] - origin[0], 2), round(p0[1] - origin[1], 2), round(z_at(*p0), 2),
                                   round(p1[0] - origin[0], 2), round(p1[1] - origin[1], 2), round(z_at(*p1), 2),
                                   kind, *[round(c, 3) for c in col]])
                    if kind == 2:
                        stats["hedge_m"] += c1 - c0
                    else:
                        stats["fenced_m"] += c1 - c0
    out = {"fences": pieces, "gates": gates, "garages": garages}
    (config.WORK_DIR / "houses.json").write_text(json.dumps(out))
    log.info("houses: %s; pieces %d, garages %d", {k: round(v) for k, v in stats.items()}, len(pieces), len(garages))


if __name__ == "__main__":
    main()
