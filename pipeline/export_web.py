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
GRID_STEP = 3  # 0.5 m DTM cells -> 1.5 m grid (keeps the bigger area light enough for phones)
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


def export_buildings(w):
    """Roof triangles (indexed) and wall triangles (unshared) with a per-building info table."""
    lod = json.load(open(f"{SRC}/buildings_lod22.json"))
    roof_v, roof_f, roof_b, wall_v, wall_u, wall_b, table, footprints = [], [], [], [], [], [], [], []
    base_index = 0
    tallest = None
    rng = random.Random(7)
    for i, b in enumerate(lod["buildings"]):
        v, f, m = np.array(b["v"], dtype=np.float64), np.array(b["f"]), np.array(b["m"])
        table.append([round(b["ground"], 2), round(b["height"], 2), round(rng.random(), 4),
                      1 if b["height"] >= TOWER_MIN_H else 0])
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


def export_props(species_colors, details=None, sampler=None):
    """Compact per-type arrays for instancing."""
    refined = f"{SRC}/instances_refined.json"  # checked against LiDAR and the street polygon (refine_props.py)
    items = json.load(open(refined if os.path.exists(refined) else f"{SRC}/instances.json"))
    props = {"trees": [], "lamps": [], "containers": [], "stops": [], "cars": [], "species": species_colors}
    for it in items:
        x, y, z = round(it["x"], 2), round(it["y"], 2), round(it["z"], 2)
        heading = round(it.get("heading", 0.0) or 0.0, 3)
        if it["type"] == "tree":
            h = max(float(it.get("height") or 6), 3.0)
            r = it.get("radius") or min(max(h * 0.4, 1.2), 5.5)
            props["trees"].append([x, y, z, round(h, 1), round(r, 1), it.get("kind", "")])
        elif it["type"] == "lamp":
            props["lamps"].append([x, y, z, heading])
        elif it["type"] == "container":
            props["containers"].append([x, y, z, heading])
        else:
            props["stops"].append([x, y, z, heading])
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
            props["network"].append({"two_way": r["two_way"], "major": r["klass"] in ("ARTERIA", "COLECTORA", "CENTRICA"),
                                     "width": r["width"], "median": r["median"], "lane": r.get("lane"),
                                     "pts": [[round(a, 2), round(b, 2), round(float(c), 2)] for (a, b), c in zip(pts, z)]})
        furn = details.get("furniture", {})
        for kind, items in furn.items():
            for it in items:
                it["z"] = round(float(sampler([it["x"]], [it["y"]])[0]), 2)
        props["furniture"] = furn
        props["walkways"] = []
        for wpts in details.get("walkways", []):
            pts = np.array(wpts)
            z = sampler(pts[:, 0], pts[:, 1])
            props["walkways"].append([[round(a, 2), round(b, 2), round(float(c), 2)] for (a, b), c in zip(pts, z)])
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
    export_streets(w, details, road_sampler)
    export_markings(w, details, road_sampler)
    grid = export_terrain(w, scene, footprints, road_dtm)
    w.save(f"{OUT}/city", {"size": scene["size"], "buildings": table, "grid": grid,
                            "tower_min_h": TOWER_MIN_H, "tallest": tallest})
    export_ortho()
    export_props(species, details, road_sampler)
    total = sum(os.path.getsize(f"{OUT}/{f}") for f in os.listdir(OUT))
    log.info("total assets %.1f MB", total / 1e6)


if __name__ == "__main__":
    main()
