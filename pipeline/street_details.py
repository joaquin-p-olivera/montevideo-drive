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
from shapely.ops import linemerge, unary_union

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


def load_signals():
    """Signals that exist in reality beyond the rule (pipeline/reference/signals.json: OSM + Mapillary, checked by eye)."""
    f = Path(__file__).parent / "reference" / "signals.json"
    return json.loads(f.read_text())["signals"] if f.exists() else []


def midblock_signals(refs, roads, road, first_group=1000):
    """Pedestrian crossings with signals between junctions: senda (two dashed lines), a signal for each direction
    at the right-hand curb 3 m before the crossing and, on undivided streets, stop lines on the approach halves."""
    marks, lights = [], []
    for g, ref in enumerate(refs):
        if ref["kind"] != "crossing":
            continue
        p = Point(ref["x"], ref["y"])
        line = min(roads.geometry, key=lambda ln: ln.distance(p))
        t = line.project(p)
        a, b = line.interpolate(max(t - 2.0, 0.0)), line.interpolate(min(t + 2.0, line.length))
        v = np.array([b.x - a.x, b.y - a.y]); v /= max(np.linalg.norm(v), 1e-6)
        n = np.array([-v[1], v[0]])
        c = np.array([p.x, p.y])
        cut = LineString([c - n * 30, c + n * 30]).intersection(road)
        pieces = [s for s in getattr(cut, "geoms", [cut]) if s.geom_type == "LineString" and s.distance(p) < 25]
        # the road polygon can have hairline gaps (asphalt/concrete seams): join pieces less than 1.5 m apart
        spans = sorted((min(np.dot(np.array(q) - c, n) for q in s.coords), max(np.dot(np.array(q) - c, n) for q in s.coords))
                       for s in pieces)
        merged = []
        for lo, hi in spans:
            if merged and lo - merged[-1][1] < 1.5:
                merged[-1][1] = max(merged[-1][1], hi)
            else:
                merged.append([lo, hi])
        segs = [LineString([c + n * lo, c + n * hi]) for lo, hi in merged if hi - lo > 2.5]
        axis = 0 if abs(v[0]) >= abs(v[1]) else 1
        for seg in segs:
            for off in (-1.4, 1.4):
                marks += [("white", m) for m in dashed_across(seg, v, off)]
            e0, e1 = np.array(seg.coords[0]), np.array(seg.coords[-1])
            for sgn in (1, -1):                       # traffic moving along +v, then along -v
                travel = v * sgn
                right = np.array([travel[1], -travel[0]])
                curb = e0 if np.dot(e0 - c, right) > np.dot(e1 - c, right) else e1
                pos = curb + right * 0.9 - travel * 3.0
                lights.append({"x": float(pos[0]), "y": float(pos[1]), "heading": float(np.arctan2(-travel[1], -travel[0])),
                               "group": first_group + g, "axis": axis, "cx": float(c[0]), "cy": float(c[1])})
                if len(segs) == 1:
                    mid = (e0 + e1) / 2
                    s0, s1 = curb - travel * 2.6, mid - travel * 2.6
                    u = (s1 - s0) / max(np.linalg.norm(s1 - s0), 1e-6)
                    marks.append(("white", LineString([s0 + u * 0.3, s1 - u * 0.15]).buffer(0.2, cap_style=2)))
    return marks, lights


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


def stations(line, step):
    """Points, unit normals (left of travel) and arc positions every `step` metres along a line."""
    n = max(int(line.length / step), 1)
    d = np.linspace(0, line.length, n + 1)
    pts = np.array([[p.x, p.y] for p in (line.interpolate(t) for t in d)])
    ahead = np.array([[p.x, p.y] for p in (line.interpolate(min(t + 1.0, line.length)) for t in d)])
    behind = np.array([[p.x, p.y] for p in (line.interpolate(max(t - 1.0, 0.0)) for t in d)])
    tan = ahead - behind
    tan /= np.maximum(np.linalg.norm(tan, axis=1, keepdims=True), 1e-6)
    return pts, np.column_stack([-tan[:, 1], tan[:, 0]]), d


def paint_tracks(line, half, ortho):
    """Painted lines along one street, traced in the orthophoto. The street is unrolled into a strip (0.25 m along,
    0.15 m across, reaching 4 m past the nominal edges because IM axes can sit metres off the paint). Every 2 m an
    8 m window looks for narrow peaks of yellow or white paint across the strip; peaks that continue with a steady
    offset for at least ~14 m become tracks. White lines must stay 2.4 m from the paved edge (no lines on parking
    strips). Returns [(color, [(arc, offset), ...])]."""
    pts, nrm, arc = stations(line, 0.25)
    offs = np.arange(-half - 4.0, half + 4.0 + 1e-6, 0.15)
    grid = pts[:, None, :] + offs[None, :, None] * nrm[:, None, :]
    flat = grid.reshape(-1, 2)
    rgb = ortho.rgb(flat).reshape(len(pts), len(offs), 3)
    edge = ortho.edge_distance(flat).reshape(len(pts), len(offs))
    lum = rgb.mean(axis=2)
    paved = edge > 0
    base = float(np.median(lum[paved])) if paved.any() else 120.0
    paint = {
        "yellow": (rgb[..., 0] - rgb[..., 2] > 40) & (rgb[..., 1] - rgb[..., 2] > 18) & (rgb[..., 0] >= rgb[..., 1] + 4)
                  & (rgb[..., 0] > base - 10) & (edge >= 1.5),
        "white": (lum > base + 32) & (rgb.max(axis=2) - rgb.min(axis=2) < 50) & (edge >= 2.4),
    }
    thr = {"yellow": 0.3, "white": 0.18}
    near = [(j, [k for k in range(len(offs)) if 0.8 <= abs(offs[k] - offs[j]) <= 1.6]) for j in range(len(offs))]
    tracks = []
    for color, m in paint.items():
        dets = []  # (row, offset)
        for i0 in range(0, max(len(pts) - 32, 1), 8):
            prof = m[i0:i0 + 32].mean(axis=0)
            for j, around in near:
                f = prof[j]
                if f < thr[color] or f < prof[max(0, j - 3):j + 4].max():
                    continue
                if around and f - prof[around].min() < thr[color] * 0.7:
                    continue
                dets.append((i0 + 16, offs[j]))
        # link detections into tracks: next window (2 m on), offset within 0.5 m
        open_tracks = []
        for row, o in sorted(dets):
            best = None
            for t in open_tracks:
                r0, o0 = t[-1]
                if 0 < row - r0 <= 16 and abs(o - o0) <= 0.5 and (best is None or abs(o - o0) < abs(o - best[-1][1])):
                    best = t
            if best is not None and best[-1][0] != row:
                best.append((row, o))
            else:
                open_tracks.append([(row, o)])
        for t in open_tracks:
            if len(t) >= 6:
                o = np.array([q[1] for q in t])
                o = np.array([np.median(o[max(0, i - 2):i + 3]) for i in range(len(o))])
                tracks.append((color, [(float(arc[q[0]]), float(oo)) for q, oo in zip(t, o)]))
    return tracks


def track_line(line, track):
    """Polyline of a track: station points offset across the street."""
    out = []
    for s_, o in track:
        p = line.interpolate(s_)
        a = line.interpolate(min(s_ + 1.0, line.length))
        b = line.interpolate(max(s_ - 1.0, 0.0))
        t = np.array([a.x - b.x, a.y - b.y])
        t /= max(np.linalg.norm(t), 1e-6)
        out.append((p.x - t[1] * o, p.y + t[0] * o))
    return LineString(out) if len(out) >= 2 else None


def steady_center(line, tracks, step=4.0, gap_bin=8.0):
    """One continuous center line from the yellow paint seen in pieces along a street. The orthophoto loses the
    paint under trees, cars and shadows, and its noise made the traced line wander; a street known to be painted
    all along (reference/markings.json) gets its paint offset binned every 8 m, outliers dropped, gaps bridged and
    smoothed over ~40 m, from the first to the last place where paint was seen."""
    pts = np.array([p for tr in tracks for p in tr], dtype=float)
    if len(pts) < 20:
        return None
    bins = (pts[:, 0] // gap_bin).astype(int)
    keys = np.unique(bins)
    centers = keys * gap_bin + gap_bin / 2
    vals = np.array([np.median(pts[bins == b, 1]) for b in keys])
    med = np.array([np.median(vals[max(0, i - 3):i + 4]) for i in range(len(vals))])
    ok = np.abs(vals - med) < 0.6
    centers, vals = centers[ok], vals[ok]
    if len(centers) < 3:
        return None
    s = np.arange(max(centers[0] - 10.0, 0.0), min(centers[-1] + 10.0, line.length), step)
    off = np.interp(s, centers, vals)
    k = 5
    off = np.array([off[max(0, i - k):i + k + 1].mean() for i in range(len(off))])
    return track_line(line, list(zip(s, off)))


def doubled_centers(roads, doubled, ortho):
    """Continuous center lines for the streets painted with a double yellow line all along: their IM pieces are
    merged into one polyline first, so the paint is followed across segment joints."""
    found = []
    for name in sorted(doubled):
        sel = roads[(roads["name"] == name) & ~roads["internal"].astype(bool) & (roads["median"] <= 0.5)]
        if sel.empty:
            continue
        merged = linemerge(list(sel.geometry))
        half = float(sel["width"].median()) / 2
        for g in getattr(merged, "geoms", [merged]):
            if g.length < 30:
                continue
            tracks = [tr for color, tr in paint_tracks(g, half, ortho) if color == "yellow"]
            ln = steady_center(g, tracks)
            if ln is not None and ln.length >= 12:
                found.append(("yellow", ln, "ARTERIA", name))
                log.info("double yellow %s: %.0f m continuous from %d traced pieces", name, ln.length, len(tracks))
    return found


def observed_lane_markings(roads, keep_out, ortho, road):
    """Center lines and lane dividers only where the orthophoto shows them (see paint_tracks), drawn clean: solid
    yellow (doubled on arterials, as painted), regularly dashed white. The same paint seen from two overlapping IM
    segments is drawn once. Also returns the yellow center lines, to put traffic where it really drives."""
    ortho.set_road(road)
    ref = Path(__file__).parent / "reference" / "markings.json"
    doubled = {d["name"] for d in json.loads(ref.read_text())["double_yellow"]} if ref.exists() else set()
    found = doubled_centers(roads, doubled, ortho)
    order = roads.assign(_len=roads.geometry.length).sort_values("_len", ascending=False)
    for _, r in order.iterrows():
        if r["internal"]:
            continue
        own_center = r["name"] in doubled and r["median"] <= 0.5
        half = (r["width"] * 2 + r["median"]) / 2 if r["median"] > 0.5 else r["width"] / 2
        for g in getattr(r.geometry, "geoms", [r.geometry]):
            if g.length < 14:
                continue
            for color, tr in paint_tracks(g, half, ortho):
                if own_center and color == "yellow":
                    continue
                ln = track_line(g, tr)
                if ln is None or ln.length < 12:
                    continue
                taken = [f for c, f, _, _ in found if c == color]
                if taken:
                    covered = ln.intersection(unary_union(taken).buffer(0.9)).length / ln.length
                    if covered > 0.4:
                        ln = ln.difference(unary_union(taken).buffer(0.9))
                        ln = max(getattr(ln, "geoms", [ln]), key=lambda q: q.length, default=None)
                        if ln is None or ln.is_empty or ln.length < 12:
                            continue
                found.append((color, ln, r["klass"], r["name"]))
    marks = []
    for color, ln, klass, name in found:
        if color == "yellow":
            geoms = [c for c in (offset_line(ln, 0.12), offset_line(ln, -0.12)) if c is not None] \
                if klass == "ARTERIA" or name in doubled else [ln]
        else:
            geoms = dashed(ln, DASH, GAP)
        for g in geoms:
            poly = strip(g, LINE_W).difference(keep_out)
            for p in getattr(poly, "geoms", [poly]):
                if p.geom_type == "Polygon" and p.area > 0.05:
                    marks.append((color, p))
    centers = [ln for color, ln, _, _ in found if color == "yellow"]
    return marks, centers


def split_carriageways(network):
    """Some avenues (the rambla) are mapped as one IM axis per carriageway, each flagged two-way. A polyline with a
    parallel partner of the same street 4-14 m away is one carriageway: traffic on it runs one way, with the
    opposite carriageway on its left (right-hand traffic), in its right lane. Every polyline gets its lane offset
    (metres to the right of its axis) so the viewer does not guess it."""
    lines = [LineString(r["pts"]) for r in network]
    pairs = 0
    for i, r in enumerate(network):
        r["lane"] = (r["median"] / 2 + r["width"] / 2) if r["median"] > 0.5 else \
            (min(r["width"] / 4, 2.2) if r["two_way"] else 0.0)
        if r["klass"] not in MAJOR or lines[i].length < 20:
            continue
        pts, nrm, _ = stations(lines[i], 5.0)
        side = []
        for j, other in enumerate(network):
            if j == i or other["name"] != r["name"] or lines[j].distance(lines[i]) > 14:
                continue
            for p, n in zip(pts, nrm):
                q = Point(*p)
                d = lines[j].distance(q)
                if 4.0 <= d <= 14.0:
                    from shapely.ops import nearest_points
                    c = nearest_points(lines[j], q)[0]
                    side.append(np.sign(np.dot([c.x - p[0], c.y - p[1]], n)))
        if len(side) >= 0.6 * len(pts):
            if np.mean(side) < 0:  # partner on the right: this axis is drawn against its traffic
                r["pts"] = r["pts"][::-1]
            r["two_way"], r["median"] = False, 0.0
            r["lane"] = r["width"] / 4 if r["width"] >= 6.4 else 0.0
            r["carriageway"] = True
            pairs += 1
    log.info("network: %d polylines are one carriageway of a dual avenue", pairs)
    return network


def snap_network(network, roads, centers, ortho):
    """Move traffic centerlines onto the street's real center: the painted yellow line where there is one, otherwise
    the middle of the paved width (the IM axes can be metres off, which put cars on the curb or the wrong lane).
    Divided avenues keep their axis, which already runs along the median."""
    cu = unary_union(centers) if centers else None
    moved = 0
    for road_ in network:
        if road_["median"] > 0.5 or road_.get("carriageway"):
            continue
        line = LineString(road_["pts"])
        if line.length < 5:
            continue
        pts, nrm, _ = stations(line, 2.0)
        new = []
        for p, n in zip(pts, nrm):
            q = None
            if cu is not None:
                a = Point(*p)
                if cu.distance(a) < 4.5:
                    from shapely.ops import nearest_points
                    c = nearest_points(cu, a)[0]
                    if abs(np.dot([c.x - p[0], c.y - p[1]], n)) > 0.7 * a.distance(c) - 0.3:  # across, not along
                        q = (c.x, c.y)
            if q is None:
                offs = np.arange(-5.0, 5.01, 0.25)
                e = ortho.edge_distance(p + offs[:, None] * n)
                if e.max() > 1.5:
                    # middle of the paved cross-section around the axis: the ridge of the edge distance
                    o = offs[np.argmax(e + 1e-3 * (5 - np.abs(offs)))]
                    q = tuple(p + o * n)
                else:
                    q = tuple(p)
            new.append(q)
        new = np.array(new)
        if len(new) >= 5:  # smooth (moving average of 5) keeping the ends
            sm = new.copy()
            for i in range(2, len(new) - 2):
                sm[i] = new[i - 2:i + 3].mean(axis=0)
            new = sm
        moved += float(np.mean(np.linalg.norm(new - pts, axis=1)) > 0.5)
        road_["pts"] = [[round(float(x), 2), round(float(y), 2)] for x, y in new]
    log.info("network: %d of %d polylines moved onto the real street center", int(moved), len(network))
    return network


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


def load_signal_evidence():
    """OSM and Mapillary traffic-signal points (reference/signal_evidence.json), local coordinates."""
    path = Path(__file__).parent / "reference" / "signal_evidence.json"
    if not path.exists():
        return None
    pts = json.loads(path.read_text())["points"]
    return {src: np.array([[p["x"], p["y"]] for p in pts if p["src"] == src]).reshape(-1, 2) for src in ("osm", "mly")}


def has_signal_evidence(evidence, center, origin):
    """An OSM signal node within 35 m of the junction, or two Mapillary traffic-light detections within 40 m."""
    c = np.asarray(center) - np.asarray(origin[:2])
    near = lambda a, r: int((np.hypot(*(a - c).T) < r).sum()) if len(a) else 0
    return near(evidence["osm"], 35.0) >= 1 or near(evidence["mly"], 40.0) >= 2


def intersections(crossings, roads, road, ortho=None, forced=(), evidence=None, origin=(0.0, 0.0)):
    """Crosswalks at the mouth of each arm, stop lines and traffic lights at intersections involving major roads."""
    marks, lights, keep_out = [], [], []
    used_refs = set()
    done = []
    corners = []  # (position, arm directions, street names, has major, mouths) for signage
    # The same junction is listed once per street pair, and bends of one street appear as crossings too: visit the
    # real junctions first (more distinct streets, more arms) so a nearby bend never hides them.
    candidates = []
    for k, (_, c) in enumerate(crossings.iterrows()):
        arms = arm_directions(c.geometry, roads)
        if len(arms) >= 3:
            candidates.append((-len({a[1]["name"] for a in arms}), -len(arms), k, c.geometry, arms))
    candidates.sort(key=lambda t: t[:3])
    for _, _, k, p, arms in candidates:
        if any(p.distance(q) < 14 for q in done):
            continue
        done.append(p)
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
        sendas = {}
        for v, r, w, d, lines in found:
            # senda peatonal delimited by two dashed lines, the usual marking in this part of Montevideo
            base = road_section(road, center, v, d + 0.5)
            for o in lines:
                sec = road_section(road, center, v, d + 0.5 + o)
                if sec is not None and sec.length <= w + 3.0:
                    marks += [("white", m) for m in dashed_across(sec, v, 0.0)]
                elif base is not None and base.length <= w + 3.0:
                    # the inner line often falls inside the junction box, where a cut across the arm spans
                    # the cross street too: paint it as the mouth section moved along the arm instead
                    marks += [("white", m) for m in dashed_across(base, v, o)]
            if lines and base is not None:
                sendas[id(r)] = (base, d + 0.5 + max(lines))
        major_names = {a[1]["name"] for a in major if a[1]["klass"] in ("ARTERIA", "COLECTORA")}
        all_names = {a[1]["name"] for a in arms}
        near_existing = any(np.hypot(l["cx"] - center[0], l["cy"] - center[1]) < 25 for l in lights)
        # signals only where an arterial/collector meets another named street with real traffic (two majors, or 4 arms)
        rule = major_names and len(all_names) >= 2 and (len(major_names) >= 2 or len(arms) >= 4)
        if evidence is not None:
            # ...and, with the survey available, only where OSM or Mapillary show signals: many arterial corners
            # have none (Solano Lopez y Verdi: yield sign; Bv. Batlle y Ordonez y Ramos, Asamblea, Verdi)
            rule = rule and has_signal_evidence(evidence, center, origin)
        hits = [i for i, f in enumerate(forced) if i not in used_refs and np.hypot(f[0] - center[0], f[1] - center[1]) < 30]
        known = bool(hits)   # reference/signals.json (each reference signals one junction only)
        used_refs.update(hits)
        if not near_existing and (rule or known):
            for v, r, w, d, sec in mouths:
                dd = (d if d is not None else reach) + ZEBRA_DEPTH + 1.5
                edge = road_section(road, center, v, dd)
                n = np.array([-v[1], v[0]])
                if edge is not None:  # just outside the left curb of the approach (-n side)
                    (x0, y0), (x1, y1) = edge.coords[0], edge.coords[-1]
                    a, b = np.array([x0, y0]), np.array([x1, y1])
                    corner = a if np.dot(a - (center + v * dd), n) < 0 else b
                    pos = corner - n * 0.9
                else:
                    pos = center + v * dd - n * (w / 2 + 0.9)
                axis = 0 if abs(v[0]) >= abs(v[1]) else 1
                heading = float(np.arctan2(v[1], v[0]))  # face outward, as at mid-block crossings
                lights.append({"x": float(pos[0]), "y": float(pos[1]), "heading": heading, "group": k, "axis": axis,
                               "cx": float(center[0]), "cy": float(center[1])})
                # solid stop line 1.2 m before the outer senda line, across the approach half of the arm
                # (the half on the signal's side); one-way arms get the full width
                senda = sendas.get(id(r))
                if senda is not None and not r["internal"]:
                    sec, outer = senda
                    (x0, y0), (x1, y1) = sec.coords[0], sec.coords[-1]
                    a, b = np.array([x0, y0]), np.array([x1, y1])
                    off = outer - (d + 0.5) + 1.2
                    a, b = a + v * off, b + v * off
                    if r["two_way"]:
                        mid = (a + b) / 2
                        near = a if np.linalg.norm(a - pos) < np.linalg.norm(b - pos) else b
                        a, b = near, mid
                    u = (b - a) / max(np.linalg.norm(b - a), 1e-6)
                    line = LineString([a + u * 0.3, b - u * (0.15 if r["two_way"] else 0.3)])
                    if line.length > 1.5:
                        marks.append(("white", line.buffer(0.2, cap_style=2)))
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
                if pos is None:
                    continue
                heading = float(np.arctan2(-v[1], -v[0]))
                # A divided junction can have another inventory node beyond
                # the centre filter. Do not infer a PARE next to a signal on
                # the same axis (Rambla / Solano, Mapillary 1997817994231226).
                if any(np.hypot(l["x"] - pos[0], l["y"] - pos[1]) < 18
                       and abs(np.cos(heading - l["heading"])) > .95 for l in lights):
                    continue
                stops.append({"x": float(pos[0]), "y": float(pos[1]), "heading": heading})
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
            out.append({"name": r["name"], "klass": r["klass"], "two_way": bool(r["two_way"]), "width": r["width"],
                        "median": r["median"],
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


def narrow_medians(road, walk_area):
    """Narrow gaps left between carriageways in the street polygon: the rambla's raised median curb (painted
    yellow). Wide green canteros are real green spaces and stay grass."""
    road = road.buffer(0)
    fp = gpd.read_file(config.WORK_DIR / "footprints.gpkg").geometry.union_all()
    gaps = road.buffer(1.3).buffer(-1.3).difference(road).difference(walk_area).difference(fp)
    out = [g for g in getattr(gaps, "geoms", [gaps])
           if g.geom_type == "Polygon" and g.area > 3 and g.area / max(g.length, 1) < 0.6]
    log.info("medians: %d narrow curbs, %.0f m2", len(out), sum(g.area for g in out))
    return out


def medial_line(poly, res=0.1):
    """Smooth centerline of a long thin polygon (skeleton of a 10 cm raster, walked end to end and smoothed)."""
    from skimage.morphology import skeletonize
    from rasterio import features
    from rasterio.transform import from_origin
    x0, y0, x1, y1 = poly.bounds
    w, h = int((x1 - x0) / res) + 3, int((y1 - y0) / res) + 3
    if w * h > 4e7:
        return None
    mask = features.rasterize([(poly, 1)], out_shape=(h, w), transform=from_origin(x0 - res, y1 + res, res, res)).astype(bool)
    sk = skeletonize(mask)
    rr, cc = np.nonzero(sk)
    if len(rr) < 5:
        return None
    pts = np.column_stack([x0 - res + (cc + 0.5) * res, y1 + res - (rr + 0.5) * res])
    # walk from one end: start at the point farthest from the centroid, then repeatedly take the nearest unvisited
    from scipy.spatial import cKDTree
    tree = cKDTree(pts)
    start = int(np.argmax(np.linalg.norm(pts - pts.mean(axis=0), axis=1)))
    seen = np.zeros(len(pts), bool)
    order, cur = [start], start
    seen[start] = True
    while True:
        d, idx = tree.query(pts[cur], k=min(12, len(pts)))
        nxt = [j for dd, j in zip(np.atleast_1d(d), np.atleast_1d(idx)) if not seen[j] and dd < 0.5]
        if not nxt:
            break
        cur = nxt[0]
        seen[cur] = True
        order.append(cur)
    line = pts[order][::3]
    if len(line) < 4:
        return None
    k = 7
    sm = np.array([line[max(0, i - k):i + k + 1].mean(axis=0) for i in range(len(line))])
    return LineString(sm).simplify(0.03)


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
    refs = load_signals()
    zebras, lights, keep_out, corners = intersections(crossings, roads, road, ortho,
                                                      forced=[(r["x"], r["y"]) for r in refs if r["kind"] == "junction"],
                                                      evidence=load_signal_evidence(), origin=origin)
    mid_marks, mid_lights = midblock_signals(refs, roads, road)
    zebras += mid_marks
    lights += mid_lights
    name_signs, stop_signs = signage(corners, road, lights)
    lanes, centers = observed_lane_markings(roads, keep_out, ortho, road)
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
    network = snap_network(split_carriageways(traffic_network(roads)), roads, centers, ortho)
    walk_area = unary_union(list(load("cb_v_sig_aceras").geometry) + list(load("cb_AceraRambla").geometry))
    walks = [w for w in walkways(roads, walk_area) if inner.contains(w.centroid)]
    gaps = narrow_medians(road, walk_area)
    # the gap is paved (asphalt fill, see export_web.py); the curb itself is ~0.4 m wide along its middle
    curbs = []
    for m in gaps:
        line = medial_line(m)
        if line is not None and line.length > 3:
            c = line.buffer(0.18, cap_style=2, join_style=1)
            curbs += [g for g in getattr(c, "geoms", [c]) if g.geom_type == "Polygon" and g.area > 0.3]
    loc = lambda geom: [[round(x - origin[0], 2), round(y - origin[1], 2)] for x, y in geom.exterior.coords]
    medians = [loc(c) for c in curbs]
    median_fill = [loc(m) for m in gaps]
    walk_out = [[[round(x - origin[0], 2), round(y - origin[1], 2)] for x, y in w.coords] for w in walks]
    rambla = unary_union(list(load("cb_AceraRambla").geometry))
    benches, bins = benches_and_bins(walks, unary_union(list(roads.geometry)), rambla)
    # Rambla promenade (IM cb_AceraRambla): its outline for the rambla paving, and the seaward edge, away from
    # the carriageway, where the low stone parapet runs
    inner_box = box(*config.BBOX)
    prom = rambla.intersection(inner_box)
    rambla_walk = [loc(g) for g in getattr(prom, "geoms", [prom]) if g.geom_type == "Polygon" and g.area > 20]
    edge = prom.boundary.difference(road.buffer(3.0)).difference(inner_box.exterior.buffer(1.0))
    rambla_edge = [[[round(x - origin[0], 2), round(y - origin[1], 2)] for x, y in g.simplify(0.2).coords]
                   for g in getattr(edge, "geoms", [edge]) if g.geom_type == "LineString" and g.length > 3.0]
    log.info("rambla: %d promenade polygons, %d seaward edges (%.0f m)", len(rambla_walk), len(rambla_edge),
             sum(LineString(e).length for e in rambla_edge))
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
           "rambla_walk": rambla_walk, "rambla_edge": rambla_edge,
           "furniture": furniture,
           "medians": medians, "median_fill": median_fill}
    (config.WORK_DIR / "street_details.json").write_text(json.dumps(out))
    log.info("walkways %d (%.1f km)", len(walks), sum(w.length for w in walks) / 1000)
    log.info("markings %d (crossings %d, lanes %d), traffic lights %d at %d intersections, network %d polylines",
             len(marks), len(zebras), len(lanes), len(lights), len({l["group"] for l in lights}), len(network))


if __name__ == "__main__":
    main()
