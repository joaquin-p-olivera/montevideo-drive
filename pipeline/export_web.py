"""Export the Buceo demo for the web viewer (three.js).

Output (site/assets):
  city.bin + city.json : quantized geometry arrays (roofs, walls, streets, terrain, collision grid)
  ortho.jpg            : LiDAR RGB orthophoto (25 cm/px)
  props.json           : trees, lamps, containers, bus stops, parked cars

Local coordinates: x = east, y = north, z = up (meters, origin = demo center at sea level).
The viewer maps them to three.js as (x, z, -y).
"""
import base64
import json
import logging
import math
import os
import random

import numpy as np
from PIL import Image
from rasterio import features
from rasterio.transform import from_origin
from scipy import ndimage as ndi

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("export_web")

import config  # noqa: E402

SRC = str(config.WORK_DIR)
OUT = str(config.WEB_ASSETS_DIR)
TOWER_MIN_H = 25.0
PAVED_SINK_M = 0.45
CAR_FRACTION = 0.35
SPECIES_COLORS = {  # leaf colors (linear RGB) per municipal species name
    "Fresno americano": [0.12, 0.24, 0.06], "Fresno europeo": [0.12, 0.24, 0.06], "Paraiso": [0.22, 0.30, 0.07],
    "Parasol de la China": [0.10, 0.21, 0.06], "Tipa": [0.15, 0.26, 0.06], "Jacaranda": [0.33, 0.24, 0.52],
    "Laurel rosa": [0.38, 0.22, 0.26], "Platano": [0.17, 0.28, 0.08], "default": [0.12, 0.23, 0.07]}
GRID_STEP = 4  # 0.5 m DTM cells -> 2 m grid (keeps the area light enough for phones; roads and sidewalks have their own meshes)
MAX_ORTHO_PX = 4096  # WebGL texture size that every device supports
MARK_Z = 0.07  # markings float this far above the road surface


class BinWriter:
    """Accumulates quantized typed arrays into one binary blob plus a JSON manifest."""

    def __init__(self):
        self.chunks, self.manifest, self.offset = [], {}, 0

    def _push(self, name, data, meta):
        raw = data.tobytes()
        pad = (-len(raw)) % 4
        self.chunks.append(raw + b"\0" * pad)
        self.manifest[name] = {"offset": self.offset, "count": int(data.size), **meta}
        self.offset += len(raw) + pad

    def add_quantized(self, name, arr, item_size):
        """Store float data as uint16 with per-component min/max (decoded in JS)."""
        arr = np.asarray(arr, dtype=np.float64).reshape(-1, item_size)
        lo, hi = arr.min(axis=0), arr.max(axis=0)
        span = np.where(hi - lo > 1e-9, hi - lo, 1.0)
        q = np.round((arr - lo) / span * 65535).astype(np.uint16)
        self._push(name, q, {"type": "u16q", "itemSize": item_size, "min": lo.tolist(), "span": span.tolist()})

    def add_raw(self, name, arr, dtype, item_size=1):
        self._push(name, np.ascontiguousarray(arr, dtype=dtype), {"type": np.dtype(dtype).name, "itemSize": item_size})

    def save(self, base_path, extra):
        blob = b"".join(self.chunks)
        with open(base_path + ".b64.txt", "w") as fh:  # the artifact host only serves text/media types
            fh.write(base64.b64encode(blob).decode())
        with open(base_path + ".json", "w") as fh:
            json.dump({"arrays": self.manifest, **extra}, fh)
        log.info("city.bin %.1f MB, %d arrays", self.offset / 1e6, len(self.manifest))


def wall_triangles(v, f):
    """Unshared wall triangles plus per-vertex horizontal coordinate u (meters along the wall)."""
    tri = v[f]
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    d = np.cross(np.array([0.0, 0.0, 1.0]), n)
    d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-12
    verts = tri.reshape(-1, 3)
    u = np.einsum("ij,ij->i", verts, np.repeat(d, 3, axis=0))
    return verts, u


def wall_frontage(verts, bld, lod):
    """Per wall vertex: 0 = faces no street (party wall, back), 1 = faces a street, 2 = faces an avenue or the rambla.
    A wall faces a street when the paved road lies within 25 m straight out from it (outward = away from its own
    building's footprint)."""
    from shapely import contains_xy
    from shapely.geometry import MultiPoint
    import geopandas as gpd
    origin = lod["origin_epsg5382"]
    road = gpd.read_file(f"{SRC}/road.geojson").geometry.union_all()
    road = road.buffer(0)
    details = json.load(open(f"{SRC}/street_details.json"))
    major = [r for r in details["network"] if r["klass"] in ("ARTERIA", "COLECTORA", "CENTRICA")]
    from shapely.geometry import LineString
    from shapely.ops import unary_union
    major_u = unary_union([LineString(r["pts"]) for r in major]).buffer(14.0) if major else None
    hulls = {}
    tri = verts.reshape(-1, 3, 3)
    tb = bld[::3]
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])[:, :2]
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    c = tri.mean(axis=1)[:, :2]
    out = np.zeros(len(tri), np.uint8)
    for b in np.unique(tb):
        sel = np.flatnonzero(tb == b)
        v = np.array(lod["buildings"][b]["v"])[:, :2]
        hull = MultiPoint(v).convex_hull
        # make normals point away from the building
        probe = c[sel] + n[sel] * 0.8
        inside = contains_xy(hull, probe[:, 0], probe[:, 1])
        nn = np.where(inside[:, None], -n[sel], n[sel])
        hit = np.zeros(len(sel), bool)
        for d in (1.5, 4.0, 8.0, 14.0, 20.0, 25.0):
            q = c[sel] + nn * d
            hit |= contains_xy(road, q[:, 0] + origin[0], q[:, 1] + origin[1])
        out[sel] = hit.astype(np.uint8)
        if major_u is not None and hit.any():
            q = c[sel] + nn * 6.0
            mj = contains_xy(major_u, q[:, 0], q[:, 1])
            out[sel[hit & mj]] = 2
    log.info("wall frontage: %.0f%% street, %.0f%% avenue", 100 * float((out >= 1).mean()), 100 * float((out == 2).mean()))
    return np.repeat(out, 3)


def building_details(lod):
    """Real doors (IM street-number access points) and plausible small parts the facade shader can't give:
    rooftop machine rooms and water tanks on flat roofs, AC units on apartment facades, shop awnings.
    Positions come from the LoD2.2 walls and roofs, so everything sits on the actual surfaces."""
    import geopandas as gpd
    from shapely import contains_xy
    from shapely.geometry import Point, Polygon
    from shapely.ops import unary_union
    fac = json.load(open(f"{SRC}/facades.json"))
    facades, doors_in = fac["buildings"], fac["doors"]
    origin = lod["origin_epsg5382"]
    road = gpd.read_file(f"{SRC}/road.geojson").geometry.union_all().buffer(0)
    rng = random.Random(11)
    segs = {}   # building -> list of wall segments
    outlines = {}
    flat_tris = {}
    for i, b in enumerate(lod["buildings"]):
        v, f, m = np.array(b["v"]), np.array(b["f"]), np.array(b["m"])
        roof = [Polygon(v[t][:, :2]) for t in f[m == 1] if Polygon(v[t][:, :2]).area > 0.01]
        if not roof:
            continue
        outline = unary_union([r.buffer(0.02) for r in roof])
        outlines[i] = outline
        flat = []
        for t in f[m == 1]:
            p = v[t]
            nrm = np.cross(p[1] - p[0], p[2] - p[0])
            area = np.linalg.norm(nrm) / 2
            if area > 2.0 and abs(nrm[2]) / (2 * area) > 0.97:
                flat.append((p, area))
        flat_tris[i] = flat
        out = []
        for t in f[m == 0]:
            p = v[t]
            nrm = np.cross(p[1] - p[0], p[2] - p[0])
            d = np.cross([0.0, 0.0, 1.0], nrm)
            dn = np.linalg.norm(d[:2])
            if dn < 1e-9:
                continue
            d = d / dn
            u = p[:, :2] @ d[:2]
            a, bb = p[np.argmin(u)], p[np.argmax(u)]
            length = float(u.max() - u.min())
            if length < 0.8:
                continue
            n2 = np.array([-d[1], d[0]])  # horizontal normal, then make it point outward
            mid = (a[:2] + bb[:2]) / 2
            if outline.contains(Point(*(mid + n2 * 0.4))):
                n2 = -n2
            out.append({"a": a[:2], "b": bb[:2], "z0": float(p[:, 2].min()), "z1": float(p[:, 2].max()), "n": n2,
                        "u0": float(u.min()), "len": length, "mid": mid})
        # dedupe the two triangles of each wall quad: keep the one spanning more height per (a, b)
        uniq = {}
        for sgm in out:
            key = tuple(np.round(np.concatenate([sgm["a"], sgm["b"]]) * 2).astype(int))
            if key not in uniq or sgm["z1"] - sgm["z0"] > uniq[key]["z1"] - uniq[key]["z0"]:
                uniq[key] = sgm
        lst = list(uniq.values())
        for sgm in lst:
            probe = [sgm["mid"] + sgm["n"] * dd for dd in (1.5, 4.0, 8.0, 14.0)]
            sgm["front"] = bool(any(contains_xy(road, q[0] + origin[0], q[1] + origin[1]) for q in probe))
        segs[i] = lst
    ang = lambda n: round(float(np.arctan2(n[0], -n[1])), 3)
    det = {"doors": [], "rooms": [], "tanks": [], "acs": [], "awnings": []}
    # doors: on the closest street-level wall of the door's building
    for dpt in doors_in:
        i = dpt["b"]
        p = np.array([dpt["x"], dpt["y"]])
        cands = [s_ for s_ in segs.get(i, []) if s_["z0"] <= lod["buildings"][i]["ground"] + 1.5 and s_["len"] >= 1.4]
        if not cands:
            continue
        def proj(s_):
            ab = s_["b"] - s_["a"]
            t = np.clip(np.dot(p - s_["a"], ab) / max(np.dot(ab, ab), 1e-9), 0, 1)
            return s_["a"] + ab * t, t
        best = min(cands, key=lambda s_: np.linalg.norm(proj(s_)[0] - p) - (3.0 if s_["front"] else 0.0))
        q, t = proj(best)
        L = best["len"]
        t = float(np.clip(t, 0.7 / L, 1 - 0.7 / L)) if L > 1.4 else 0.5
        q = best["a"] + (best["b"] - best["a"]) * t + best["n"] * 0.04
        style = facades[i]["style"]
        det["doors"].append([round(float(q[0]), 2), round(float(q[1]), 2), round(best["z0"], 2), ang(best["n"]),
                             0 if style == "house" else 1])
    for i, lst in segs.items():
        fa = facades[i]
        b = lod["buildings"][i]
        style = fa["style"]
        # rooftop: machine room + tank on apartment buildings, a tank on many houses (on a flat roof part only)
        flat = flat_tris.get(i, [])
        if flat:
            p, _ = max(flat, key=lambda t: t[1])
            def sample_in(tri):
                r1, r2 = rng.random(), rng.random()
                if r1 + r2 > 1:
                    r1, r2 = 1 - r1, 1 - r2
                return tri[0] + (tri[1] - tri[0]) * r1 + (tri[2] - tri[0]) * r2
            inner = outlines[i].buffer(-1.6)
            for kind, prob in ((("room", 0.95), ("tank", 0.8)) if style != "house" else (("tank", 0.45),)):
                if rng.random() > prob:
                    continue
                for _ in range(8):
                    q = sample_in(p)
                    if inner.contains(Point(q[0], q[1])):
                        rot = round(rng.random() * np.pi, 3)
                        if kind == "room":
                            det["rooms"].append([round(q[0], 2), round(q[1], 2), round(q[2], 2), rot])
                        else:
                            det["tanks"].append([round(q[0], 2), round(q[1], 2), round(q[2], 2), 0 if style == "house" else 1])
                        break
        # facades facing the street
        fh, gh = fa["floor_h"], fa["ground_h"]
        for s_ in lst:
            if not s_["front"]:
                continue
            if style in ("block", "tower") and s_["len"] >= 2.5:
                for k in range(fa["floors"] - 1):
                    if rng.random() < 0.18:
                        z = s_["z0"] + gh + fh * k + 0.2
                        if z > s_["z1"] - 1.0:
                            break
                        t = 0.15 + 0.7 * rng.random()
                        q = s_["a"] + (s_["b"] - s_["a"]) * t + s_["n"] * 0.2
                        det["acs"].append([round(float(q[0]), 2), round(float(q[1]), 2), round(z, 2), ang(s_["n"])])
            shop = (style in ("block", "tower") and s_["z0"] <= b["ground"] + 1.0) or fa["shop_permit"]
            if shop and s_["len"] >= 4.0 and s_["z0"] <= b["ground"] + 1.0 and rng.random() < 0.6:
                # awnings centred on the shader's 4.5 m shop bays (u = wall coordinate + seed * 7)
                seed7 = 0.0  # bays are drawn per building seed in the viewer; centre on the wall instead
                nb = int(s_["len"] // 4.5)
                for kb in range(max(nb, 1)):
                    if rng.random() < 0.5:
                        continue
                    t = (kb + 0.5) / max(nb, 1)
                    q = s_["a"] + (s_["b"] - s_["a"]) * t + s_["n"] * 0.6
                    det["awnings"].append([round(float(q[0]), 2), round(float(q[1]), 2), round(s_["z0"] + gh - 0.95, 2),
                                           ang(s_["n"]), rng.randrange(6), round(min(3.8, s_["len"] / max(nb, 1) - 0.4), 2)])
    log.info("building details: %s", {k: len(v) for k, v in det.items()})
    return det


def export_buildings(w):
    """Roof triangles (indexed) and wall triangles (unshared) with a per-building info table."""
    lod = json.load(open(f"{SRC}/buildings_lod22.json"))
    roof_v, roof_f, roof_b, wall_v, wall_u, wall_b, table, footprints = [], [], [], [], [], [], [], []
    base_index = 0
    tallest = None
    rng = random.Random(7)
    fac_path = f"{SRC}/facades.json"
    facades = json.load(open(fac_path))["buildings"] if os.path.exists(fac_path) else None
    style_id = {"house": 0, "block": 1, "tower": 2, "glass": 3}
    mat_id = {"plaster": 0, "brick": 1, "concrete": 2, "stone": 3}
    for i, b in enumerate(lod["buildings"]):
        v, f, m = np.array(b["v"], dtype=np.float64), np.array(b["f"]), np.array(b["m"])
        row = [round(b["ground"], 2), round(b["height"], 2), round(rng.random(), 4), 1 if b["height"] >= TOWER_MIN_H else 0]
        if facades is not None:
            fa = facades[i]
            # style, material, facade rgb, floor height, ground-floor height, shop permit (see facades.py)
            row += [style_id[fa["style"]], mat_id[fa["material"]], *fa["color"], fa["floor_h"], fa["ground_h"],
                    1 if fa["shop_permit"] else 0]
        table.append(row)
        rf = f[m == 1]
        if tallest is None or b["height"] > tallest["h"]:
            tallest = {"x": round(float(v[:, 0].mean()), 1), "y": round(float(v[:, 1].mean()), 1), "h": round(b["height"], 1),
                       "top": round(float(v[:, 2].max()), 1)}
        if len(rf):
            used = np.unique(rf)
            remap = np.full(len(v), -1)
            remap[used] = np.arange(len(used)) + base_index
            roof_v.append(v[used])
            roof_f.append(remap[rf])
            roof_b.append(np.full(len(used), i, dtype=np.uint16))
            base_index += len(used)
            top = float(v[:, 2].max())
            footprints.extend((v[t][:, :2], top) for t in rf)
        wf = f[m == 0]
        if len(wf):
            verts, u = wall_triangles(v, wf)
            wall_v.append(verts)
            wall_u.append(u)
            wall_b.append(np.full(len(verts), i, dtype=np.uint16))
    w.add_quantized("roof_pos", np.vstack(roof_v), 3)
    w.add_raw("roof_idx", np.concatenate(roof_f), np.uint32)
    w.add_raw("roof_bld", np.concatenate(roof_b), np.uint16)
    w.add_quantized("wall_pos", np.vstack(wall_v), 3)
    w.add_quantized("wall_u", np.concatenate(wall_u), 1)
    w.add_raw("wall_bld", np.concatenate(wall_b), np.uint16)
    w.add_raw("wall_front", wall_frontage(np.vstack(wall_v), np.concatenate(wall_b), lod), np.uint8)
    log.info("buildings: %d, roof verts %d, wall verts %d", len(table), base_index, sum(len(x) for x in wall_v))
    return table, footprints, tallest


def road_surface_split(v, t, details):
    """Split road triangles into asphalt / concrete by the nearest inventoried centerline."""
    from shapely.geometry import LineString, Point
    from shapely.strtree import STRtree
    lines = [LineString(s["pts"]) for s in details["surfaces"] if len(s["pts"]) > 1]
    kinds = [s["surface"] for s in details["surfaces"] if len(s["pts"]) > 1]
    tree = STRtree(lines)
    cent = v[t].mean(axis=1)
    idx = tree.query_nearest([Point(x, y) for x, y in cent[:, :2]], return_distance=False)
    concrete = np.zeros(len(t), dtype=bool)
    concrete[idx[0]] = np.array([kinds[j] == "concrete" for j in idx[1]])
    return t[~concrete], t[concrete]


def export_streets(w, details, road_sampler):
    s = np.load(f"{SRC}/street_meshes.npz")
    asphalt_t, concrete_t = road_surface_split(s["road_v"], s["road_t"], details)
    road_v = s["road_v"].copy()
    # pave the narrow gaps between carriageways (the median curb itself is drawn on top in the viewer)
    fill_v, fill_t = [], []
    base = len(road_v)
    for ring in details.get("median_fill", []):
        from shapely.geometry import Polygon
        from shapely.ops import triangulate
        poly = Polygon(ring)
        for tri in triangulate(poly):
            if not poly.buffer(0.01).contains(tri.centroid):
                continue
            pts = np.array(tri.exterior.coords[:3])
            fill_v.extend(np.column_stack([pts, np.zeros(3)]))
            fill_t.append([base, base + 1, base + 2])
            base += 3
    if fill_v:
        road_v = np.vstack([road_v, np.array(fill_v)])
        asphalt_t = np.vstack([asphalt_t, np.array(fill_t)])
    road_v[:, 2] = road_sampler(road_v[:, 0], road_v[:, 1]) + 0.02  # follow the flattened road surface
    w.add_quantized("road_pos", road_v, 3)
    w.add_raw("road_idx", asphalt_t.ravel(), np.uint32)
    w.add_raw("road_concrete_idx", concrete_t.ravel(), np.uint32)
    log.info("road: %d asphalt tris, %d concrete tris", len(asphalt_t), len(concrete_t))
    for key in ("sidewalk", "curb"):
        w.add_quantized(f"{key}_pos", s[f"{key}_v"], 3)
        w.add_raw(f"{key}_idx", s[f"{key}_t"].ravel(), np.uint32)
        log.info("%s: %d verts, %d tris", key, len(s[f"{key}_v"]), len(s[f"{key}_t"]))


def block_any(mask, step):
    """True where any cell of each step x step block is True."""
    ny, nx = mask.shape[0] // step, mask.shape[1] // step
    return mask[:ny * step, :nx * step].reshape(ny, step, nx, step).any(axis=(1, 3))


def export_markings(w, details, dtm_sampler):
    """Triangulate marking polygons and drape them just above the road surface."""
    import mapbox_earcut as earcut
    pos, col = [], []
    for m in details["markings"]:
        pts = np.array(m["poly"], dtype=np.float64)
        if len(pts) < 3:
            continue
        tris = earcut.triangulate_float64(pts, np.array([len(pts)], dtype=np.uint32)).reshape(-1, 3)
        z = dtm_sampler(pts[:, 0], pts[:, 1]) + MARK_Z
        p3 = np.column_stack([pts, z])
        for tri in tris:
            a, b, c = p3[tri]
            if np.cross(b - a, c - a)[2] < 0:  # face up
                b, c = c, b
            pos.extend([a, b, c])
            col.extend([1 if m["color"] == "yellow" else 0] * 3)
    if pos:
        w.add_quantized("mark_pos", np.array(pos), 3)
        w.add_raw("mark_col", np.array(col, dtype=np.uint8), np.uint8)
    log.info("markings: %d triangles", len(pos) // 3)


ROAD_OPEN_M = 30.0  # bumps narrower than this inside the road area (medians, mounds, DTM noise) are flattened


def road_surface_dtm(scene):
    """DTM with a morphological opening restricted to paved cells: removes bumps the road would otherwise climb,
    while keeping its slopes (opening preserves monotone profiles). Non-paved cells keep the original DTM."""
    from scipy import ndimage
    dtm = np.load(f"{SRC}/dtm.npy")
    paved = np.load(f"{SRC}/paved.npy")
    k = int(round(ROAD_OPEN_M / scene["cell"])) | 1
    big = 1e4
    lo = ndimage.minimum_filter(np.where(paved, dtm, big), size=k)
    lo = np.where(lo > big / 2, dtm, lo)
    opened = ndimage.maximum_filter(np.where(paved, lo, -big), size=k)
    opened = np.where(paved & (opened > -big / 2), np.minimum(opened, dtm), dtm)
    smooth = ndimage.gaussian_filter(opened, 2.0)
    road = np.where(paved, np.minimum(smooth, dtm), dtm)
    log.info("road surface: max lowering %.2f m, cells lowered >0.3 m: %d", float((dtm - road).max()), int(((dtm - road) > 0.3).sum()))
    return road


def make_dtm_sampler(scene, dtm=None):
    from scipy import ndimage
    dtm = np.load(f"{SRC}/dtm.npy") if dtm is None else dtm
    cell, (W, H) = scene["cell"], scene["size"]

    def sample(x, y):
        c = (np.asarray(x) + W / 2) / cell - 0.5
        r = (H / 2 - np.asarray(y)) / cell - 0.5
        return ndimage.map_coordinates(dtm, [r, c], order=1, mode="nearest")
    return sample


def export_terrain(w, scene, footprints, road_dtm=None):
    """1 m height grid (true ground), a sink mask under paved areas and a building occupancy grid."""
    dtm = np.load(f"{SRC}/dtm.npy") if road_dtm is None else road_dtm  # cars follow the road surface
    paved = np.load(f"{SRC}/paved.npy")
    sink = ndi.binary_dilation(paved, iterations=4)
    half = GRID_STEP // 2  # sample at the center of each GRID_STEP x GRID_STEP block
    h = dtm[half::GRID_STEP, half::GRID_STEP]
    ny0, nx0 = h.shape
    sink_grid = block_any(sink, GRID_STEP)[:ny0, :nx0]
    paved_grid = block_any(paved, GRID_STEP)[:ny0, :nx0]
    ny, nx = h.shape
    cell = scene["cell"] * GRID_STEP
    size = scene["size"]
    transform = from_origin(-size[0] / 2, size[1] / 2, cell, cell)
    # roof top (m, rounded up) per cell; taller buildings drawn last so they win on overlaps
    ordered = sorted(footprints, key=lambda item: item[1])
    shapes = (({"type": "Polygon", "coordinates": [[*map(tuple, t), tuple(t[0])]]}, int(min(math.ceil(top) + 1, 255)))
              for t, top in ordered)
    roof_top = features.rasterize(shapes, out_shape=(ny, nx), transform=transform, fill=0, dtype=np.uint8)
    occ = roof_top > 0
    flags = sink_grid.astype(np.uint8) | (paved_grid.astype(np.uint8) << 2)
    w.add_quantized("height", h.ravel(), 1)
    w.add_raw("flags", flags.ravel(), np.uint8)
    w.add_raw("roof_top", roof_top.ravel(), np.uint8)
    log.info("terrain grid %dx%d @ %.1f m, occupied %.1f%%, paved %.1f%%", nx, ny, cell, 100 * occ.mean(), 100 * paved_grid.mean())
    return {"nx": nx, "ny": ny, "cell": cell, "sink": PAVED_SINK_M}


def export_ortho():
    img = Image.open(f"{SRC}/ortho.png").convert("RGB")
    if max(img.size) > MAX_ORTHO_PX:
        k = MAX_ORTHO_PX / max(img.size)
        img = img.resize((round(img.width * k), round(img.height * k)), Image.LANCZOS)
    img.save(f"{OUT}/ortho.jpg", quality=86, optimize=True)
    img.resize((img.width // 8, img.height // 8), Image.LANCZOS).save(f"{OUT}/ortho_small.jpg", quality=80)
    log.info("ortho %s -> %.1f MB", img.size, os.path.getsize(f"{OUT}/ortho.jpg") / 1e6)


def bus_stop_kinds():
    """Shelter type of every IM bus stop (paradas layer): 0 sign pole only ("Sin refugio" / no data), 1 wooden
    shelter with a pitched roof ("Madera", the old Montevideo type, as in Mapillary on Rivera and the Rambla),
    2 modern metal-and-glass shelter ("Basico", "Chapa", "Otros"), 3 the same with an advertising panel."""
    path = os.path.join(config.WFS_DIR, "vyt_v_uptu_ubic_paradas_con_horarios.geojson")
    if not os.path.exists(path):
        return lambda x, y: 2
    scene = json.load(open(f"{SRC}/scene.json"))
    ox, oy = scene["origin_epsg5382"][:2]
    stops = []
    for f in json.load(open(path))["features"]:
        p = f["properties"]
        gx, gy = f["geometry"]["coordinates"][:2]
        kind_name, state = str(p.get("tipo_refugio") or "").strip(), str(p.get("refugio") or "").strip()
        if state in ("Sin refugio", "Sin dato", "") or kind_name in ("Sin dato", ""):
            kind = 0
        elif kind_name == "Madera":
            kind = 1
        else:
            kind = 3 if p.get("cod_paleta_publicitaria") == 1 else 2
        stops.append((gx - ox, gy - oy, kind))

    def lookup(x, y):
        best = min(stops, key=lambda t: (t[0] - x) ** 2 + (t[1] - y) ** 2)
        return best[2] if (best[0] - x) ** 2 + (best[1] - y) ** 2 < 8.0 ** 2 else 2
    return lookup


def export_props(species_colors, details=None, sampler=None, bdetails=None):
    """Compact per-type arrays for instancing."""
    refined = f"{SRC}/instances_refined.json"  # checked against LiDAR and the street polygon (refine_props.py)
    items = json.load(open(refined if os.path.exists(refined) else f"{SRC}/instances.json"))
    props = {"trees": [], "palms": [], "lamps": [], "containers": [], "stops": [], "cars": [], "species": species_colors}
    stop_kind = bus_stop_kinds()
    for it in items:
        x, y, z = round(it["x"], 2), round(it["y"], 2), round(it["z"], 2)
        heading = round(it.get("heading", 0.0) or 0.0, 3)
        if it["type"] == "tree":
            h = max(float(it.get("height") or 6), 3.0)
            r = it.get("radius") or min(max(h * 0.4, 1.2), 5.5)
            props["trees"].append([x, y, z, round(h, 1), round(r, 1), it.get("kind", "")])
        elif it["type"] == "palm":
            props["palms"].append([x, y, z, it["height"], it["species"]])
        elif it["type"] == "lamp":
            props["lamps"].append([x, y, z, heading])
        elif it["type"] == "container":
            props["containers"].append([x, y, z, heading])
        else:
            props["stops"].append([x, y, z, heading, stop_kind(x, y)])
    rng = random.Random(42)
    with open(f"{SRC}/parking_spots.csv") as fh:
        next(fh)
        for line in fh:
            x, y, z, hd = map(float, line.split(","))
            if rng.random() < CAR_FRACTION:
                props["cars"].append([x, y, z, round(math.radians(hd), 3), rng.randrange(8)])
    if details is not None:
        props["lights"] = [[round(l["x"], 2), round(l["y"], 2), round(float(sampler([l["x"]], [l["y"]])[0]), 2),
                            round(l["heading"], 3), l["group"], l["axis"]] for l in details["lights"]]
        props["network"] = []
        for r in details["network"]:
            pts = np.array(r["pts"])
            z = sampler(pts[:, 0], pts[:, 1])
            # Preserve IM names even on segments omitted by the current NPC graph.
            rules = {k: r[k] for k in ("name", "speed_kmh", "direction") if r.get(k)}
            props["network"].append({**rules, "two_way": r["two_way"], "major": r["klass"] in ("ARTERIA", "COLECTORA", "CENTRICA"),
                                     "width": r["width"], "median": r["median"], "lane": r.get("lane"),
                                     "pts": [[round(a, 2), round(b, 2), round(float(c), 2)] for (a, b), c in zip(pts, z)]})
        furn = details.get("furniture", {})
        for kind, items in furn.items():
            for it in items:
                it["z"] = round(float(sampler([it["x"]], [it["y"]])[0]), 2)
        props["furniture"] = furn
        props["medians"] = details.get("medians", [])
        props["rambla"] = {"walk": details.get("rambla_walk", []), "edge": details.get("rambla_edge", [])}
        props["walkways"] = []
        for wpts in details.get("walkways", []):
            pts = np.array(wpts)
            z = sampler(pts[:, 0], pts[:, 1])
            props["walkways"].append([[round(a, 2), round(b, 2), round(float(c), 2)] for (a, b), c in zip(pts, z)])
    if bdetails is not None:
        props["bdetails"] = bdetails
    if os.path.exists(f"{SRC}/houses.json"):
        props["houses"] = json.load(open(f"{SRC}/houses.json"))  # front fences, gates, garage doors (houses.py)
    # overhead street-lighting cables (IM lighting network, aerial or unknown laying; underground ones skipped)
    cab_path = os.path.join(config.WFS_DIR, "ssmm_v_utap_tramo_linea.geojson")
    props["cables"] = []
    if os.path.exists(cab_path) and sampler is not None:
        import geopandas as gpd
        scene = json.load(open(f"{SRC}/scene.json"))
        ox, oy = scene["origin_epsg5382"][:2]
        x0, y0, x1, y1 = config.BBOX
        for _, r in gpd.read_file(cab_path).iterrows():
            if "Subterr" in str(r.get("desc_tipo_tendido")):
                continue
            for g in getattr(r.geometry, "geoms", [r.geometry]):
                pts = [(x - ox, y - oy) for x, y in g.coords if x0 < x < x1 and y0 < y < y1]
                if len(pts) < 2:
                    continue
                arr = np.array(pts)
                z = sampler(arr[:, 0], arr[:, 1])
                props["cables"].append([[round(a, 2), round(b, 2), round(float(c), 2)] for (a, b), c in zip(arr, z)])
    with open(f"{OUT}/props.json", "w") as fh:
        json.dump(props, fh, separators=(",", ":"))
    log.info("props: %s", {k: len(v) for k, v in props.items() if k != "species"})


def main():
    os.makedirs(OUT, exist_ok=True)
    scene = json.load(open(f"{SRC}/scene.json"))
    species = SPECIES_COLORS
    w = BinWriter()
    details = json.load(open(f"{SRC}/street_details.json"))
    sampler = make_dtm_sampler(scene)
    road_dtm = road_surface_dtm(scene)
    road_sampler = make_dtm_sampler(scene, road_dtm)
    table, footprints, tallest = export_buildings(w)
    bdetails = building_details(json.load(open(f"{SRC}/buildings_lod22.json"))) if os.path.exists(f"{SRC}/facades.json") else None
    export_streets(w, details, road_sampler)
    export_markings(w, details, road_sampler)
    grid = export_terrain(w, scene, footprints, road_dtm)
    w.save(f"{OUT}/city", {"size": scene["size"], "buildings": table, "grid": grid,
                            "tower_min_h": TOWER_MIN_H, "tallest": tallest})
    export_ortho()
    export_props(species, details, road_sampler, bdetails)
    total = sum(os.path.getsize(f"{OUT}/{f}") for f in os.listdir(OUT))
    log.info("total assets %.1f MB", total / 1e6)


if __name__ == "__main__":
    main()
