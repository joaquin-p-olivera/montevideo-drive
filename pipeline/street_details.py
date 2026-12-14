"""Street details from the municipal road inventory: surface type, markings, crosswalks, traffic lights, traffic network.

Inputs (data/wfs): cb_v_sig_vias (centerlines), vyt_v_sig_inventario_vial (width, surface, two-way, median, class),
cb_v_sig_cruces_montevideo (intersections). Output: data/work/street_details.json in local meters (x east, y north).

Rules (Montevideo-like, simplified):
- crosswalks (zebra) on every arm of intersections that involve an avenue, collector or boulevard
- traffic lights where at least two such roads cross
- markings only on non-local roads: double yellow center on two-way undivided roads, white dashed lane
  dividers on wide carriageways; local streets stay unmarked
"""
import json
from pathlib import Path
import logging

import geopandas as gpd
import numpy as np
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

import config

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("street_details")

MAJOR = {"ARTERIA", "COLECTORA", "CENTRICA"}
MAJOR_VIA_TYPES = {"AVENIDA", "BULEVAR", "RAMBLA"}
DEFAULT_WIDTH = 7.5
LANE_W = 3.2
DASH, GAP = 3.0, 6.0
LINE_W = 0.12
ZEBRA_DEPTH, STRIPE_W, STRIPE_GAP = 3.0, 0.5, 0.6
MARGIN = 15.0  # keep generated items this far inside the area


def load(name):
    gdf = gpd.read_file(config.WFS_DIR / f"{name}.geojson").set_crs(config.CRS, allow_override=True)
    return gdf.clip(box(*config.BBOX))


def attach_inventory(vias, inventory):
    """Copy width / surface / two-way / median / class from the best-overlapping inventory segment."""
    inv = inventory.reset_index(drop=True)
    inv_buf = inv.geometry.buffer(6)
    out = []
    for _, v in vias.iterrows():
        geom = v.geometry
        best, best_len = None, 0.0
        for i in inv.sindex.query(geom.buffer(6)):
            overlap = geom.intersection(inv_buf.iloc[i]).length
            if overlap > best_len:
                best, best_len = i, overlap
        r = inv.iloc[best] if best is not None and best_len > 0.3 * geom.length else None
        tipo_via = v.get("tipo") or "CALLE"
        out.append({
            "geometry": geom, "name": v.get("nom_calle") or "",
            "klass": (r["tipo_via"] if r is not None else ("ARTERIA" if tipo_via in MAJOR_VIA_TYPES else "LOCAL")),
            "width": float(r["ancho_calzada"]) if r is not None and r["ancho_calzada"] else DEFAULT_WIDTH,
            "two_way": (str(r["doble_via"]).upper().startswith("S")) if r is not None else tipo_via in MAJOR_VIA_TYPES,
            "median": float(r["ancho_cant_central"] or 0) if r is not None else 0.0,
            "surface": ("concrete" if r is not None and str(r["firme"]).upper().startswith("HORM") else "asphalt"),
            "internal": tipo_via.startswith("CIRCULACION"),
        })
    return gpd.GeoDataFrame(out, crs=config.CRS)


def offset_line(line, d):
    try:
        g = line.offset_curve(d)
    except Exception:
        return None
    return g if not g.is_empty and g.geom_type == "LineString" else None


def dashed(line, dash, gap):
    parts, t = [], 0.0
    while t < line.length:
        seg = LineString([line.interpolate(t), line.interpolate(min(t + dash, line.length))])
        if seg.length > 0.2:
            parts.append(seg)
        t += dash + gap
    return parts


def strip(line, width):
    return line.buffer(width / 2, cap_style=2, join_style=2)


class OrthoPaint:
    """Road paint seen in the LiDAR orthophoto (25 cm): bright, low-saturation (white) or yellow pixels relative to
    the surrounding asphalt. Used to keep only markings that exist in reality and to trace them where they are."""

    def __init__(self):
        from PIL import Image
        img = np.asarray(Image.open(config.WORK_DIR / "ortho.png").convert("RGB")).astype(np.float32)
        self.img = img
        x0, y0, x1, y1 = config.BBOX
        self.x0, self.y1 = x0, y1
        self.res = (x1 - x0) / img.shape[1]

    def rgb(self, pts):
        pts = np.asarray(pts)
        c = np.clip(((pts[:, 0] - self.x0) / self.res).astype(int), 0, self.img.shape[1] - 1)
        r = np.clip(((self.y1 - pts[:, 1]) / self.res).astype(int), 0, self.img.shape[0] - 1)
        return self.img[r, c]

    def set_road(self, road):
        """Distance (m) from each pixel to the edge of the paved area, for keeping lines off curbs and parking."""
        import cv2
        from rasterio import features
        from rasterio.transform import from_origin
        polys = [g for g in getattr(road, "geoms", [road]) if g.geom_type == "Polygon"]
        mask = features.rasterize([(p, 1) for p in polys], out_shape=self.img.shape[:2],
                                  transform=from_origin(self.x0, self.y1, self.res, self.res)).astype(np.uint8)
        self.edge = cv2.distanceTransform(mask, cv2.DIST_L2, 5) * self.res

    def edge_distance(self, pts):
        pts = np.asarray(pts)
        c = np.clip(((pts[:, 0] - self.x0) / self.res).astype(int), 0, self.edge.shape[1] - 1)
        r = np.clip(((self.y1 - pts[:, 1]) / self.res).astype(int), 0, self.edge.shape[0] - 1)
        return self.edge[r, c]

    def lum(self, pts):
        """Bilinear luminance at world points."""
        import cv2
        if not hasattr(self, "_lum"):
            self._lum = cv2.cvtColor(self.img.astype(np.uint8), cv2.COLOR_RGB2GRAY).astype(np.float32)
        pts = np.asarray(pts, dtype=np.float64)
        c = ((pts[:, 0] - self.x0) / self.res - 0.5).astype(np.float32)[None, :]
        r = ((self.y1 - pts[:, 1]) / self.res - 0.5).astype(np.float32)[None, :]
        return cv2.remap(self._lum, c, r, cv2.INTER_LINEAR)[0]

    def paint(self, pts, base):
        """Per point: 0 none, 1 white, 2 yellow (base = local asphalt brightness)."""
        rgb = self.rgb(pts)
        b = rgb.mean(axis=1)
        mx, mn = rgb.max(axis=1), rgb.min(axis=1)
        white = (b > base + 38) & (mx - mn < 45)
        yellow = (rgb[:, 0] > base + 15) & (rgb[:, 0] - rgb[:, 2] > 55) & (rgb[:, 1] > rgb[:, 2] + 25)
        return np.where(yellow, 2, np.where(white, 1, 0))

    def asphalt_level(self, line, width):
        pts = sample_area(line, width)
        return float(np.median(self.rgb(pts).mean(axis=1))) if len(pts) else 120.0


def sample_line(line, step=0.25):
    n = max(int(line.length / step), 2)
    return np.array([[p.x, p.y] for p in (line.interpolate(t, normalized=True) for t in np.linspace(0, 1, n))])


def sample_area(line, width, step=1.0):
    out = []
    for o in np.arange(-width / 2, width / 2 + 0.01, step):
        c = offset_line(line, o) if abs(o) > 0.01 else line
        if c is not None:
            out.append(sample_line(c, step))
    return np.vstack(out) if out else np.zeros((0, 2))


def load_crosswalks():
    """Zebras that exist in reality (pipeline/reference/crosswalks.json, checked by eye on the orthophoto)."""
    f = Path(__file__).parent / "reference" / "crosswalks.json"
    return json.loads(f.read_text())["zebras"] if f.exists() else []


def reference_zebras(refs):
    out = []
    for x, y, ax, ay, length, depth in refs:
        axis, n = np.array([ax, ay]), np.array([-ay, ax])
        start = np.array([x, y]) - axis * length / 2 - n * depth / 2
        section = LineString([start, start + axis * length])
        out += zebra(section, n, depth)
    return out


def mouth_lines(section, v, ortho):
    """Transverse lines painted across an arm near its mouth, from the orthophoto: offsets (m, along v) of rows whose
    brightness clearly exceeds the rows 1.5 m around them over most of the road width. A painted line spans the
    whole width, so cars and patches do not register. Returns the offsets of the lines found between 1.5 m inside
    the mouth and 4 m out, strongest first."""
    (x0, y0), (x1, y1) = section.coords[0], section.coords[-1]
    a, b = np.array([x0, y0]), np.array([x1, y1])
    w = np.linalg.norm(b - a)
    if w < 3.5:
        return []
    mid, n = (a + b) / 2, (b - a) / w
    offs = np.arange(-5.5, 5.51, 0.125)
    ts = np.arange(-w / 2 + 0.8, w / 2 - 0.8, 0.2)
    pts = mid + offs[:, None, None] * v + ts[None, :, None] * n
    lum = ortho.lum(pts.reshape(-1, 2)).reshape(len(offs), len(ts))
    q = np.percentile(lum, 65, axis=1)
    k = int(1.5 / 0.125)
    local = np.array([np.median(q[max(0, i - k):i + k + 1]) for i in range(len(q))])
    d = q - local
    peaks = [(d[i], offs[i]) for i in range(1, len(d) - 1)
             if d[i] >= 10 and d[i] >= d[i - 1] and d[i] >= d[i + 1] and -4.0 <= offs[i] <= 4.0]
    peaks.sort(reverse=True)
    out = []
    for _, o in peaks:
        if all(abs(o - p) > 1.0 for p in out):
            out.append(float(o))
    return out


def dashed_across(section, v, off, dash=0.6, gap=0.6, width=0.2):
    (x0, y0), (x1, y1) = section.coords[0], section.coords[-1]
    a, b = np.array([x0, y0]) + v * off, np.array([x1, y1]) + v * off
    L = np.linalg.norm(b - a)
    u = (b - a) / max(L, 1e-6)
    out, t = [], 0.3
    while t + dash <= L - 0.3:
        out.append(LineString([a + u * t, a + u * (t + dash)]).buffer(width / 2, cap_style=2))
        t += dash + gap
    return out


def chunks(line, length=40.0):
    """Split a line into pieces of about `length` metres."""
    n = max(int(round(line.length / length)), 1)
    from shapely.ops import substring
    return [substring(line, line.length * i / n, line.length * (i + 1) / n) for i in range(n)]


def observed_lane_markings(roads, keep_out, ortho, road):
    """Center lines and lane dividers only where the orthophoto shows them. The IM road axes can sit metres off the
    painted center, so each 40 m piece is scanned across its whole carriageway: a line is a narrow peak of yellow or
    white paint along the piece, inside the paved area and at least 2.4 m from its edge (parking lanes carry no
    lines). Kept lines are drawn clean: solid yellow, regularly dashed white."""
    ortho.set_road(road)
    marks = []
    for _, r in roads.iterrows():
        if r["internal"]:
            continue
        half = (r["width"] * 2 + r["median"]) / 2 if r["median"] > 0.5 else r["width"] / 2
        for piece in chunks(r.geometry):
            if piece.length < 12:
                continue
            base = ortho.asphalt_level(piece, max(2 * half - 4, 2))
            offs, curves, yel, wht = [], [], [], []
            for o in np.arange(-half - 4.0, half + 4.01, 0.2):
                c = offset_line(piece, o) if abs(o) > 0.01 else piece
                if c is None:
                    continue
                pts = sample_line(c, 0.25)
                edge = ortho.edge_distance(pts)
                if np.mean(edge >= 2.4) < 0.8:
                    continue  # off the carriageway or on the parking strip
                rgb = ortho.rgb(pts)
                y = (rgb[:, 0] - rgb[:, 2] > 40) & (rgb[:, 1] - rgb[:, 2] > 18) & (rgb[:, 0] >= rgb[:, 1] + 4) & (rgb[:, 0] > base - 10)
                wt = (rgb.mean(axis=1) > base + 32) & (rgb.max(axis=1) - rgb.min(axis=1) < 50)
                offs.append(o); curves.append(c); yel.append(y.mean()); wht.append(wt.mean())
            found = []
            for color, prof, thr in (("yellow", yel, 0.3), ("white", wht, 0.18)):
                for i in range(len(prof)):
                    around = [prof[j] for j in range(len(prof)) if 0.8 <= abs(offs[j] - offs[i]) <= 1.6]
                    if (prof[i] >= thr and prof[i] == max(prof[max(0, i - 3):i + 4])
                            and (not around or prof[i] - min(around) >= thr * 0.7)
                            and all(abs(offs[i] - f[1]) > 1.2 for f in found)):
                        found.append((color, offs[i], curves[i]))
            for color, o, c in found:
                geoms = [c] if color == "yellow" else dashed(c, DASH, GAP)
                for g in geoms:
                    poly = strip(g, LINE_W).difference(keep_out)
                    for p in getattr(poly, "geoms", [poly]):
                        if p.geom_type == "Polygon" and p.area > 0.05:
                            marks.append((color, p))
    return marks


def arm_directions(point, roads, radius=4.0):
    """Unit vectors from an intersection outward along each road touching it, with that road's attributes."""
    arms = []
    for i in roads.sindex.query(point.buffer(radius)):
        r = roads.iloc[i]
        line = r.geometry
        if line.distance(point) > radius:
            continue
        d0 = line.project(point)
        for sign in (1, -1):
            d1 = d0 + sign * 8.0
            if 0 <= d1 <= line.length:
                q = line.interpolate(d1)
                p = line.interpolate(d0)
                v = np.array([q.x - p.x, q.y - p.y])
                if np.linalg.norm(v) > 1:
                    arms.append((v / np.linalg.norm(v), r))
    # merge near-duplicate arms (same direction from different segments)
    merged = []
    for v, r in arms:
        if all(np.dot(v, m[0]) < 0.75 for m in merged):
            merged.append((v, r))
    return merged


def road_section(road, center, v, d, half_len=30.0):
    """Piece of the road polygon cut by the line across the arm at distance d (the one containing the arm axis)."""
    c = center + v * d
    n = np.array([-v[1], v[0]])
    cut = LineString([c - n * half_len, c + n * half_len]).intersection(road)
    pt = Point(*c)
    for g in getattr(cut, "geoms", [cut]):
        if g.geom_type == "LineString" and g.distance(pt) < 0.5:
            return g
    return None


def find_mouth(road, center, v, arm_width):
    """First distance from the intersection center where the road narrows back to the arm's own width."""
    for d in np.arange(2.0, 32.0, 0.5):
        sec = road_section(road, center, v, d)
        if sec is not None and sec.length <= arm_width * 1.25 + 1.0:
            return d, sec
    return None, None


def zebra(section, v, depth):
    """Stripes along the road direction, repeated across the section (with a small margin to the curbs)."""
    (x0, y0), (x1, y1) = section.coords[0], section.coords[-1]
    a, b = np.array([x0, y0]), np.array([x1, y1])
    across = (b - a) / max(np.linalg.norm(b - a), 1e-6)
    width = np.linalg.norm(b - a) - 0.6
    out, t = [], 0.3 + STRIPE_GAP / 2
    while t + STRIPE_W <= width + 0.3:
        p, q = a + across * t, a + across * (t + STRIPE_W)
        out.append(Polygon([p, q, q + v * depth, p + v * depth]))
        t += STRIPE_W + STRIPE_GAP
    return out


def intersections(crossings, roads, road, ortho=None):
    """Crosswalks at the mouth of each arm, stop lines and traffic lights at intersections involving major roads."""
    marks, lights, keep_out = [], [], []
    done = []
    corners = []  # (position, arm directions, street names, has major, mouths) for signage
    for k, (_, c) in enumerate(crossings.iterrows()):
        p = c.geometry
        if any(p.distance(q) < 14 for q in done):  # the same intersection is listed once per street pair
            continue
        done.append(p)
        arms = arm_directions(p, roads)
        if len(arms) < 3:
            continue
        major = [a for a in arms if a[1]["klass"] in MAJOR and not a[1]["internal"]]
        center = np.array([p.x, p.y])
        mouths = []
        for v, r in arms:
            w = r["width"] * (2 if r["median"] > 0.5 else 1) + r["median"]
            d, sec = find_mouth(road, center, v, w)
            mouths.append((v, r, w, d, sec))
        reach = max([m[3] for m in mouths if m[3] is not None] or [8.0])
        keep_out.append(p.buffer(reach + ZEBRA_DEPTH + 1.0))
        corners.append({"center": center, "mouths": mouths, "k": k})
        found = []  # per arm: (v, r, w, d, offsets of the senda edges) or None
        for v, r, w, d, sec in mouths:
            if d is None or ortho is None:
                continue
            start_sec = road_section(road, center, v, d + 0.5)
            if start_sec is None:
                continue
            lines = sorted(mouth_lines(start_sec, v, ortho)[:2])
            if lines and (len(lines) == 1 or not 1.8 <= lines[1] - lines[0] <= 4.5):
                lines = [lines[-1] - 2.8, lines[-1]]  # one edge found: the senda is ~2.8 m wide toward the centre
            found.append((v, r, w, d, lines))
        painted = [f[4][1] for f in found if f[4]]
        if len(painted) >= 2:
            # sendas are painted as a set: arms where the photo is unclear (trees, cars) get the same as the others
            outer = float(np.median(painted))
            found = [(v, r, w, d, lines or [outer - 2.8, outer]) for v, r, w, d, lines in found]
        for v, r, w, d, lines in found:
            # senda peatonal delimited by two dashed lines, the usual marking in this part of Montevideo
            for o in lines:
                sec = road_section(road, center, v, d + 0.5 + o)
                if sec is not None and sec.length <= w + 3.0:
                    marks += [("white", m) for m in dashed_across(sec, v, 0.0)]
        major_names = {a[1]["name"] for a in major if a[1]["klass"] in ("ARTERIA", "COLECTORA")}
        all_names = {a[1]["name"] for a in arms}
        near_existing = any(np.hypot(l["cx"] - center[0], l["cy"] - center[1]) < 25 for l in lights)
        # signals only where an arterial/collector meets another named street with real traffic (two majors, or 4 arms)
        if not near_existing and major_names and len(all_names) >= 2 and (len(major_names) >= 2 or len(arms) >= 4):
            for v, r, w, d, sec in mouths:
                dd = (d if d is not None else reach) + ZEBRA_DEPTH + 1.5
                edge = road_section(road, center, v, dd)
                n = np.array([-v[1], v[0]])
                if edge is not None:  # just outside the right-hand curb of the approach (-n side)
                    (x0, y0), (x1, y1) = edge.coords[0], edge.coords[-1]
                    a, b = np.array([x0, y0]), np.array([x1, y1])
                    corner = a if np.dot(a - (center + v * dd), n) < 0 else b
                    pos = corner - n * 0.9
                else:
                    pos = center + v * dd - n * (w / 2 + 0.9)
                axis = 0 if abs(v[0]) >= abs(v[1]) else 1
                heading = float(np.arctan2(-v[1], -v[0]))  # signal faces traffic arriving along -v
                lights.append({"x": float(pos[0]), "y": float(pos[1]), "heading": heading, "group": k, "axis": axis,
                               "cx": float(center[0]), "cy": float(center[1])})
    return marks, lights, unary_union(keep_out) if keep_out else Polygon(), corners


def curb_corner(road, center, v, d):
    """Point just outside the right-hand curb (seen by traffic arriving along -v) at distance d along the arm."""
    edge = road_section(road, center, v, d)
    n = np.array([-v[1], v[0]])
    if edge is None:
        return None
    (x0, y0), (x1, y1) = edge.coords[0], edge.coords[-1]
    a, b = np.array([x0, y0]), np.array([x1, y1])
    corner = a if np.dot(a - (center + v * d), n) < 0 else b
    return corner - n * 0.9


def signage(corners, road, lights):
    """Street name signs at every intersection, PARE signs where a local street meets a major one without signals."""
    names, stops = [], []
    lit = [(l["cx"], l["cy"]) for l in lights]
    for c in corners:
        center, mouths = c["center"], c["mouths"]
        signal = any(np.hypot(x - center[0], y - center[1]) < 25 for x, y in lit)
        street_names = sorted({m[1]["name"] for m in mouths if m[1]["name"]})
        if len(street_names) >= 2:
            v, r, w, d, sec = mouths[0]
            pos = curb_corner(road, center, v, (d or 6.0) - 0.5)
            other = next((m for m in mouths if m[1]["name"] != r["name"]), None)
            if pos is not None and other is not None:
                names.append({"x": float(pos[0]), "y": float(pos[1]), "a": r["name"], "b": other[1]["name"],
                              "ha": float(np.arctan2(v[1], v[0])), "hb": float(np.arctan2(other[0][1], other[0][0]))})
        has_major = any(m[1]["klass"] in MAJOR for m in mouths)
        if has_major and not signal:
            for v, r, w, d, sec in mouths:
                if r["klass"] in MAJOR or d is None:
                    continue
                pos = curb_corner(road, center, v, d + ZEBRA_DEPTH + 1.0)
                if pos is not None:
                    stops.append({"x": float(pos[0]), "y": float(pos[1]), "heading": float(np.arctan2(-v[1], -v[0]))})
    return names, stops


def benches_and_bins(walks, roads_union, rambla):
    """Benches every ~30 m along walkways on the rambla promenade, facing away from the road; a bin every other bench."""
    benches, bins = [], []
    for w in walks:
        if not rambla.contains(w.interpolate(0.5, normalized=True)):
            continue
        k = 0
        for t in np.arange(10.0, w.length - 5, 30.0):
            p0, p1 = w.interpolate(t), w.interpolate(min(t + 1, w.length))
            d = np.array([p1.x - p0.x, p1.y - p0.y])
            d /= max(np.linalg.norm(d), 1e-6)
            n = np.array([-d[1], d[0]])
            base = np.array([p0.x, p0.y])
            side = n if Point(*(base + n * 3)).distance(roads_union) > Point(*(base - n * 3)).distance(roads_union) else -n
            pos = base + side * 1.4
            if not rambla.contains(Point(*pos)):
                continue
            benches.append({"x": float(pos[0]), "y": float(pos[1]), "heading": float(np.arctan2(side[1], side[0]))})
            if k % 2 == 0:
                q = pos + d * 1.6
                bins.append({"x": float(q[0]), "y": float(q[1])})
            k += 1
    return benches, bins


def traffic_network(roads):
    """Centerline polylines usable by moving traffic (two-way or major roads, no internal driveways)."""
    out = []
    for _, r in roads.iterrows():
        if r["internal"]:
            continue
        geom = r.geometry
        for g in getattr(geom, "geoms", [geom]):
            if g.length < 5:
                continue
            out.append({"klass": r["klass"], "two_way": bool(r["two_way"]), "width": r["width"], "median": r["median"],
                        "pts": [[round(x, 2), round(y, 2)] for x, y in g.coords]})
    return out


def walkways(roads, walk_area):
    """Pedestrian paths: each street centerline offset to the middle of the sidewalk on both sides."""
    paths = []
    inside = walk_area.buffer(-0.4)
    for _, r in roads.iterrows():
        if r["internal"]:
            continue
        half = (r["width"] * (2 if r["median"] > 0.5 else 1) + r["median"]) / 2
        for side in (1, -1):
            best, best_len = None, 0.0
            for extra in (1.0, 1.6, 2.4, 3.5, 5.0, 7.0):
                c = offset_line(r.geometry, side * (half + extra))
                if c is None:
                    continue
                part = c.intersection(inside)
                if part.length > best_len:
                    best, best_len = part, part.length
            if best is None or best_len < 8:
                continue
            for g in getattr(best, "geoms", [best]):
                if g.geom_type == "LineString" and g.length >= 8:
                    paths.append(g)
    return paths


def to_local(obj, origin):
    ox, oy = origin[0], origin[1]
    if isinstance(obj, Polygon):
        return [[round(x - ox, 2), round(y - oy, 2)] for x, y in list(obj.exterior.coords)[:-1]]
    return obj


def main():
    scene = json.loads((config.WORK_DIR / "scene.json").read_text())
    origin = scene["origin_epsg5382"]
    vias = load("cb_v_sig_vias").explode(index_parts=False)
    vias = vias[vias.geometry.geom_type == "LineString"].reset_index(drop=True)
    inventory = load("vyt_v_sig_inventario_vial").explode(index_parts=False).reset_index(drop=True)
    crossings = load("cb_v_sig_cruces_montevideo").reset_index(drop=True)
    roads = attach_inventory(vias, inventory)
    log.info("roads %d (major %d, concrete %d), crossings %d", len(roads), int(roads["klass"].isin(MAJOR).sum()),
             int((roads["surface"] == "concrete").sum()), len(crossings))
    inner = box(*config.BBOX).buffer(-MARGIN)
    road = gpd.read_file(config.WORK_DIR / "road.geojson").geometry.union_all()
    ortho = OrthoPaint()
    zebras, lights, keep_out, corners = intersections(crossings, roads, road, ortho)
    name_signs, stop_signs = signage(corners, road, lights)
    lanes = observed_lane_markings(roads, keep_out, ortho, road)
    inside = road.buffer(-0.35)  # nothing painted outside the carriageway
    marks = []
    for c, p in zebras + lanes:
        clipped = p.intersection(inside)
        for g in getattr(clipped, "geoms", [clipped]):
            if g.geom_type == "Polygon" and g.area > 0.04 and inner.contains(g.centroid):
                marks.append((c, g))
    # the few real zebras (checked by eye) cross parking entrances outside the street polygon: keep them whole
    marks += [("white", z) for z in reference_zebras(load_crosswalks())]
    lights = [l for l in lights if inner.contains(Point(l["x"], l["y"]))]
    network = traffic_network(roads)
    walk_area = unary_union(list(load("cb_v_sig_aceras").geometry) + list(load("cb_AceraRambla").geometry))
    walks = [w for w in walkways(roads, walk_area) if inner.contains(w.centroid)]
    walk_out = [[[round(x - origin[0], 2), round(y - origin[1], 2)] for x, y in w.coords] for w in walks]
    rambla = unary_union(list(load("cb_AceraRambla").geometry))
    benches, bins = benches_and_bins(walks, unary_union(list(roads.geometry)), rambla)
    racks = [{"x": float(g.x), "y": float(g.y)} for g in load("vyt_bi_bicicletarios").geometry if g.geom_type == "Point"]
    def local(items):
        for it in items:
            it["x"] = round(it["x"] - origin[0], 2)
            it["y"] = round(it["y"] - origin[1], 2)
        return items
    furniture = {"names": local(name_signs), "stops": local(stop_signs), "benches": local(benches),
                 "bins": local(bins), "racks": local(racks)}
    log.info("furniture: %s", {k: len(v) for k, v in furniture.items()})
    for road in network:
        road["pts"] = [[x - origin[0], y - origin[1]] for x, y in road["pts"]]
    for l in lights:
        for k in ("x", "cx"):
            l[k] -= origin[0]
        for k in ("y", "cy"):
            l[k] -= origin[1]
    surfaces = [{"surface": r["surface"], "width": r["width"] * (2 if r["median"] > 0.5 else 1) + r["median"],
                 "pts": [[x - origin[0], y - origin[1]] for x, y in r.geometry.coords]} for _, r in roads.iterrows()]
    out = {"markings": [{"color": c, "poly": to_local(p, origin)} for c, p in marks],
           "lights": lights, "network": network, "surfaces": surfaces, "walkways": walk_out,
           "furniture": furniture}
    (config.WORK_DIR / "street_details.json").write_text(json.dumps(out))
    log.info("walkways %d (%.1f km)", len(walks), sum(w.length for w in walks) / 1000)
    log.info("markings %d (crossings %d, lanes %d), traffic lights %d at %d intersections, network %d polylines",
             len(marks), len(zebras), len(lanes), len(lights), len({l["group"] for l in lights}), len(network))


if __name__ == "__main__":
    main()
