"""Facade attributes per building, from data rather than chance.

For every LoD2.2 building:
  - style: tower (>= 25 m), block (apartment building, "propiedad horizontal" parcel, >= 7 m) or house;
  - floors and ground-floor height from the LiDAR height;
  - facade color: measured on the facade in street photos where there are any (reference/facade_colors.json, from
    facade_photos.py); otherwise the parapet ring of the roof seen in the 2024 orthophoto (in Montevideo the parapet
    carries the facade finish: brick, white or colored plaster, concrete), classified into a material and a tint;
  - shops on the ground floor: a building permit for commerce on the parcel, or an apartment building on an avenue;
  - doors: every street-number access point of the IM ("accesos_puerta") on the facade closest to it.

Per wall triangle, export_web.py adds whether it faces a street (and which kind), so shops, doors and the main
facade treatment go where the street really is.

Output: work/facades.json
"""
import colorsys
import json
import logging
from pathlib import Path

import geopandas as gpd
import numpy as np
from shapely.geometry import Point, Polygon
from shapely.strtree import STRtree

import config

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("facades")

TOWER_MIN_H = 25.0
BLOCK_MIN_H = 7.0
STYLES = {"house": 0, "block": 1, "tower": 2, "glass": 3}
MATERIALS = {"plaster": 0, "brick": 1, "concrete": 2, "stone": 3}


def load(name):
    return gpd.read_file(config.WFS_DIR / f"{name}.geojson").set_crs(config.CRS, allow_override=True)


class Ortho:
    def __init__(self):
        from PIL import Image
        self.img = np.asarray(Image.open(config.WORK_DIR / "ortho.png").convert("RGB")).astype(np.float32) / 255
        x0, y0, x1, y1 = config.BBOX
        self.x0, self.y1, self.res = x0, y1, (x1 - x0) / self.img.shape[1]

    def ring(self, poly, inner=0.15, outer=0.9):
        """Pixels of the band just inside a footprint outline (the parapet)."""
        band = poly.buffer(-inner).difference(poly.buffer(-outer))
        if band.is_empty:
            return np.zeros((0, 3))
        x0, y0, x1, y1 = band.bounds
        xs = np.arange(x0, x1, self.res)
        ys = np.arange(y0, y1, self.res)
        if not len(xs) or not len(ys):
            return np.zeros((0, 3))
        gx, gy = np.meshgrid(xs, ys)
        from shapely import contains_xy
        m = contains_xy(band, gx.ravel(), gy.ravel())
        px, py = gx.ravel()[m], gy.ravel()[m]
        c = np.clip(((px - self.x0) / self.res).astype(int), 0, self.img.shape[1] - 1)
        r = np.clip(((self.y1 - py) / self.res).astype(int), 0, self.img.shape[0] - 1)
        return self.img[r, c]


def classify_color(px):
    """Facade material and a plausible facade tint from parapet pixels (linear-ish sRGB 0..1)."""
    if len(px) < 8:
        return "plaster", [0.82, 0.80, 0.74]
    lum = px.mean(axis=1)
    px = px[(lum > 0.25) & (lum < 0.97)]  # drop shadows and blown highlights
    if len(px) < 8:
        return "plaster", [0.82, 0.80, 0.74]
    r, g, b = (float(c) for c in np.median(px, axis=0))
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    hue = h * 360
    if (hue < 28 or hue > 340) and s > 0.28 and v < 0.75:
        return "brick", [0.55, 0.30, 0.22]  # ladrillo visto (the texture gives the real look)
    if s < 0.10 and v < 0.62:
        return "concrete", [0.62, 0.62, 0.60]
    if s < 0.10:
        return "plaster", [0.90, 0.89, 0.86]
    # colored plaster: keep the hue, tone it toward what a painted wall looks like from the street
    s2 = float(np.clip(s * 0.8, 0.08, 0.45))
    v2 = float(np.clip(v * 1.1, 0.55, 0.92))
    if 30 <= hue <= 60 and s < 0.35:
        return "stone" if v < 0.7 else "plaster", [round(c, 3) for c in colorsys.hsv_to_rgb(h, s2, v2)]
    return "plaster", [round(c, 3) for c in colorsys.hsv_to_rgb(h, s2, v2)]


def photo_colors():
    """Facade colours measured in street photos (facade_photos.py), by footprint index. Only buildings seen in at
    least two photos whose views agree."""
    path = Path(__file__).parent / "reference" / "facade_colors.json"
    if not path.exists():
        return {}
    return trusted_colors(json.loads(path.read_text())["buildings"])


def trusted_colors(buildings):
    """Apply the same photo quality gates to local and regional observations."""
    out = {}
    for b in buildings:
        h, s, v = colorsys.rgb_to_hsv(*b["rgb"])
        # strongly cool tints are mostly glass, sky or shade in the samples, rarely paint: not trusted
        cool = 0.45 < h < 0.75 and s > 0.12
        bricky = b.get("brick_views", 0) >= 2 and b.get("brick_views", 0) >= 0.3 * b["photos"]
        if b["photos"] >= 2 and (bricky or (b["spread"] <= 0.06 and not cool)):
            out[b["footprint"]] = (b["rgb"], b.get("brick", 0.0), b["photos"], b.get("brick_views", 0))
    return out


def from_photo(seen, roof_material, roof_color):
    """Material and facade tint from what the photos show (colours already exposure-normalized and white-balanced
    by facade_photos.py). Exposed brick wins when a quarter of the wall samples look like brick; a brick reading
    from the roof parapet is only overturned when several photos show no brick at all."""
    rgb, brick, photos, brick_views = seen
    # brick when a quarter of all samples look like brick, or when a third of the wall reads as brick in at least
    # 30% of the photos (the others often miss the wall: position and compass are a few metres / degrees off)
    if brick >= 0.25 or (brick_views >= 2 and brick_views >= 0.3 * photos):
        return "brick", [0.55, 0.30, 0.22]
    if roof_material == "brick" and (brick > 0.05 or brick_views > 0 or photos < 3):
        return roof_material, roof_color
    h, s, v = colorsys.rgb_to_hsv(*rgb)
    v2 = float(np.clip(v, 0.35, 0.92))
    s2 = float(np.clip(s * 1.2, 0.0, 0.45))   # the dominant colour still mixes in some shade and sky light
    material = "concrete" if s < 0.06 and v2 < 0.6 else "plaster"
    return material, [round(c, 3) for c in colorsys.hsv_to_rgb(h, s2, v2)]


def floor_layout(height, style):
    floors_h = 2.9 if style != "house" else 3.1
    ground_h = 3.6 if style in ("block", "tower", "glass") else 3.1
    floors = max(1, int(round((height - ground_h) / floors_h)) + 1)
    return floors, floors_h, ground_h


def main():
    lod = json.loads((config.WORK_DIR / "buildings_lod22.json").read_text())
    origin = lod["origin_epsg5382"]
    fps = gpd.read_file(config.WORK_DIR / "footprints.gpkg")
    tree = STRtree(list(fps.geometry))
    permits = load("ic_v_ce_permisos_construccion_geom")
    shop_padrones = set(permits[permits["dsc_destino"].str.contains("Comerc", na=False)]["padron"].astype(int))
    doors = load("cb_v_mdg_accesos_puerta")
    ortho = Ortho()
    photos = photo_colors()
    out = []
    for b in lod["buildings"]:
        v = np.array(b["v"])
        c = Point(*(v[:, :2].mean(axis=0) + np.array(origin[:2])))
        idx = tree.query(c.buffer(2.0))
        fp_i = min(idx, key=lambda i: fps.geometry.iloc[i].distance(c)) if len(idx) else None
        fp = fps.iloc[fp_i] if fp_i is not None else None
        height = float(b["height"])
        ph = bool(fp["ph"]) if fp is not None else False
        padron = int(fp["padron"]) if fp is not None and fp["padron"] == fp["padron"] else None
        poly = fp.geometry if fp is not None else Polygon(v[:, :2] + np.array(origin[:2])).convex_hull
        material, color = classify_color(ortho.ring(poly))
        # glazed high-rises keep the roof reading (their shader draws glass and balconies in its own colours);
        # other towers take the measured colour of their upper floors
        seen = photos.get(fp_i) if fp_i is not None else None
        if seen is not None and height >= 45 and material == "concrete":
            seen = None
        if seen is not None:
            material, color = from_photo(seen, material, color)
        if height >= TOWER_MIN_H:
            style = "tower"
            if material == "concrete" and height >= 45:
                style = "glass"  # glazed high-rise (Torres Diamantis, More Buceo)
        elif ph and height >= BLOCK_MIN_H:
            style = "block"
        else:
            style = "house"
        if style == "house" and material == "plaster" and min(color) > 0.8 and seen is None:
            # The parapet reads white for most houses (light roofs and membranes blur it); real house fronts in
            # Buceo range from white to creams, greys and the odd pastel, so whites get a plausible spread.
            # This tint is a guess per parcel, not a measurement.
            palette = [[0.92, 0.91, 0.88]] * 8 + [[0.88, 0.85, 0.78], [0.86, 0.80, 0.68], [0.78, 0.78, 0.76],
                       [0.83, 0.76, 0.64], [0.90, 0.84, 0.64], [0.86, 0.72, 0.62], [0.74, 0.78, 0.80],
                       [0.80, 0.82, 0.72], [0.70, 0.68, 0.64]]
            k = ((padron or 0) * 2654435761) % len(palette)
            color = palette[k]
        if style == "tower" and seen is None and material != "brick":
            # an unmeasured tower: the parapet seen from above (often a roof garden or membrane) says little about
            # its facades, which on the rambla and Rivera are mostly white or cream
            material, color = "plaster", [0.9, 0.89, 0.86]
        floors, floors_h, ground_h = floor_layout(height, style)
        out.append({"padron": padron, "style": style, "material": material, "color": color, "floors": floors,
                    "floor_h": floors_h, "ground_h": ground_h, "shop_permit": padron in shop_padrones})
    # doors: access points on their own parcel's building (or the nearest one within 12 m)
    by_padron = {}
    for i, f in enumerate(out):
        by_padron.setdefault(f["padron"], []).append(i)
    lod_polys = []
    for b in lod["buildings"]:
        v = np.array(b["v"])[:, :2] + np.array(origin[:2])
        lod_polys.append(Point(*v.mean(axis=0)))
    doors_out = []
    for _, d in doors.iterrows():
        p = d.geometry
        if p is None or p.geom_type != "Point":
            continue
        cands = by_padron.get(int(d["padron"]) if d["padron"] == d["padron"] else None, [])
        if not cands:
            near = [i for i, q in enumerate(lod_polys) if q.distance(p) < 25]
            cands = near
        if not cands:
            continue
        i = min(cands, key=lambda k: lod_polys[k].distance(p))
        doors_out.append({"b": i, "x": round(p.x - origin[0], 2), "y": round(p.y - origin[1], 2),
                          "num": int(d["num_puerta"]) if d["num_puerta"] == d["num_puerta"] else None})
    stats = {}
    for f in out:
        k = f"{f['style']}/{f['material']}"
        stats[k] = stats.get(k, 0) + 1
    (config.WORK_DIR / "facades.json").write_text(json.dumps({"buildings": out, "doors": doors_out}))
    log.info("facades: %d buildings %s; doors %d; shop permits %d", len(out), stats, len(doors_out),
             sum(f["shop_permit"] for f in out))


if __name__ == "__main__":
    main()
