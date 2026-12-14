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


def lane_markings(roads, keep_out):
    """Polygons (with color) for center lines and lane dividers on major roads, cut back from intersections."""
    marks = []
    for _, r in roads.iterrows():
        if r["klass"] not in MAJOR or r["internal"]:
            continue
        line, w = r.geometry, r["width"]
        lines = []
        if r["median"] > 0.5:  # divided avenue: centerline runs in the median, one carriageway each side
            if w >= 2 * LANE_W:
                for side in (1, -1):
                    c = offset_line(line, side * (r["median"] / 2 + w / 2))
                    if c is not None:
                        lines += [("white", g) for g in dashed(c, DASH, GAP)]
        elif r["two_way"]:
            for d in (0.15, -0.15):
                c = offset_line(line, d)
                if c is not None:
                    lines.append(("yellow", c))
            if w >= 4 * LANE_W:
                for d in (w / 4, -w / 4):
                    c = offset_line(line, d)
                    if c is not None:
                        lines += [("white", g) for g in dashed(c, DASH, GAP)]
        elif w >= 2 * LANE_W:
            n_lanes = int(w // LANE_W)
            for k in range(1, n_lanes):
                c = offset_line(line, -w / 2 + k * w / n_lanes)
                if c is not None:
                    lines += [("white", g) for g in dashed(c, DASH, GAP)]
        for color, g in lines:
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


def intersections(crossings, roads, road):
    """Crosswalks at the mouth of each arm, stop lines and traffic lights at intersections involving major roads."""
    marks, lights, keep_out = [], [], []
    done = []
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
        if not major:
            continue
        for v, r, w, d, sec in mouths:
            if d is None:
                continue
            start_sec = road_section(road, center, v, d + 0.5)
            if start_sec is None:
                continue
            marks += [("white", z) for z in zebra(start_sec, v, ZEBRA_DEPTH)]
            if r["klass"] in MAJOR:  # stop line across the approaching half (right-hand traffic) or the full one-way width
                stop = road_section(road, center, v, d + 0.5 + ZEBRA_DEPTH + 0.8)
                if stop is not None:
                    (x0, y0), (x1, y1) = stop.coords[0], stop.coords[-1]
                    a, b = np.array([x0, y0]), np.array([x1, y1])
                    n = np.array([-v[1], v[0]])
                    if r["two_way"] or r["median"] > 0.5:  # keep the half on the approaching traffic's right (-n side)
                        mid = center + v * (d + 0.5 + ZEBRA_DEPTH + 0.8)
                        a = a if np.dot(a - mid, n) < 0 else b
                        b = mid
                    marks.append(("white", LineString([a, b]).buffer(0.2, cap_style=2)))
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
    return marks, lights, unary_union(keep_out) if keep_out else Polygon()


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
    zebras, lights, keep_out = intersections(crossings, roads, road)
    lanes = lane_markings(roads, keep_out)
    inside = road.buffer(-0.35)  # nothing painted outside the carriageway
    marks = []
    for c, p in zebras + lanes:
        clipped = p.intersection(inside)
        for g in getattr(clipped, "geoms", [clipped]):
            if g.geom_type == "Polygon" and g.area > 0.04 and inner.contains(g.centroid):
                marks.append((c, g))
    lights = [l for l in lights if inner.contains(Point(l["x"], l["y"]))]
    network = traffic_network(roads)
    walk_area = unary_union(list(load("cb_v_sig_aceras").geometry) + list(load("cb_AceraRambla").geometry))
    walks = [w for w in walkways(roads, walk_area) if inner.contains(w.centroid)]
    walk_out = [[[round(x - origin[0], 2), round(y - origin[1], 2)] for x, y in w.coords] for w in walks]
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
           "lights": lights, "network": network, "surfaces": surfaces, "walkways": walk_out}
    (config.WORK_DIR / "street_details.json").write_text(json.dumps(out))
    log.info("walkways %d (%.1f km)", len(walks), sum(w.length for w in walks) / 1000)
    log.info("markings %d (zebra/stop %d, lanes %d), traffic lights %d at %d intersections, network %d polylines",
             len(marks), len(zebras), len(lanes), len(lights), len({l["group"] for l in lights}), len(network))


if __name__ == "__main__":
    main()
