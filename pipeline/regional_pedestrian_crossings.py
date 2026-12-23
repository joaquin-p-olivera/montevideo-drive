"""Assess road links against emitted street surfaces and usable sidewalk triangles."""
from collections import Counter
from functools import lru_cache
import math

import numpy as np
import shapely as geo
from shapely.geometry import LineString, Point

from regional_seams import primitives
from regional_world import require
from world_grid import tile_at, tile_id

# Simulation limits in metres, not traffic or accessibility regulations.
APPROACH = 4.
CORNER_SETBACK = 2.5
SIGNAL_MATCH = 3.
RAMP_SEARCH = 3.
SURFACE_TOL = .002


def candidates(sid, data, nav):
    """Adjacent corners only. The closing pair of a T junction may be diagonal."""
    for site in data.get("evidenceSites", []):
        if site["kind"] != "crosswalk-evidence":
            continue
        center = np.asarray(site["worldXY"])
        axis = np.asarray(site["axis"])
        length = site["lengthM"]
        require(.99 <= np.linalg.norm(axis) <= 1.01 and 0 < length <= 40 and site["depthM"] > 0
                and site["owner"] == sid == tile_id(*tile_at(*center)), "Invalid reviewed zebra")
        yield (dict(id=site["id"], basis="reviewed-zebra", worldXY=center.tolist()),
               axis / np.linalg.norm(axis), length, site["depthM"])

    for junction in nav.get("junctions", []):
        x, y = junction["worldXY"]
        corners = sorted(set(map(tuple, junction["candidateCornersXY"])),
                         key=lambda p: (math.atan2(p[1]-y, p[0]-x), p))
        if len(corners) < 2:
            continue
        for i, (a, b) in enumerate(zip(corners, corners[1:]+corners[:1])):
            if i == 1 and len(corners) == 2:
                break
            length = math.dist(a, b)
            center = (np.asarray(a)+b)/2
            if not 4 <= length <= 20 or math.dist(center, (x, y)) < 3:
                continue
            u, v = np.subtract(a, [x, y]), np.subtract(b, [x, y])
            angle = abs(math.degrees(math.atan2(u[0]*v[1]-u[1]*v[0], u @ v)))
            if not 45 <= angle <= 135:
                continue
            # Move the chord away from the junction so adjacent crossings
            # land on different parts of the corner.
            axis = np.subtract(b, a)/length
            normal = np.array([-axis[1], axis[0]])
            offset = (center - [x, y]) @ normal
            if abs(offset) < 3:
                continue
            center += math.copysign(CORNER_SETBACK, offset) * normal
            yield (dict(id=f'{junction["sourceId"]}:{i}', basis="inferred-corners",
                        junctionIds=[junction["sourceId"]], worldXY=center.tolist()),
                   axis, length, None)


def surface_index(root, tile, mesh, excluded):
    origin = tile["origin"][:2]
    layers = {}
    for key, (vertices, faces) in primitives((root/tile["assets"]["streets"]["path"]).read_bytes()).items():
        xy = vertices[:, [0, 2]].astype(float)*[1, -1] + origin
        triangles = geo.polygons(xy[faces])
        layers[key] = geo.STRtree(triangles[geo.area(triangles) > 0])
    polygons = []
    if mesh["triangles"]:
        xy = np.asarray(mesh["verticesLocalMm"])/1000 + origin
        polygons = geo.polygons(xy[np.asarray(mesh["triangles"])])
        if excluded:
            polygons[list(excluded)] = None  # Preserve original triangle indices.
    return layers, geo.STRtree(polygons)


def coverage(trees, key, window):
    parts = []
    for layers, _ in trees.values():
        if key in layers:
            tree = layers[key]
            parts.extend(tree.geometries[tree.query(window, predicate="intersects")])
    # Quantize before union to tolerate independent float32 GLB coordinates.
    return geo.union_all(parts, grid_size=.001).buffer(SURFACE_TOL)


def landing(trees, ray):
    hits = []
    for sid, (_, tree) in trees.items():
        for i in tree.query(ray, predicate="intersects"):
            overlap = tree.geometries[i].intersection(ray)
            if overlap.length > .001:
                distance = overlap.distance(Point(ray.coords[0]))
                hits.append((distance, sid, int(i), overlap.length))
    if hits:
        distance, sid, i, span = min(hits)
        point = ray.interpolate(distance + min(.05, span/2))
        return [sid, i], list(point.coords[0])


def ramp_evidence(nav, sectors, xy):
    point = Point(xy)
    nearby = {}
    for sid in sectors:
        for item in nav[sid].get("rampSegments", []):
            if any(LineString(line).distance(point) <= RAMP_SEARCH for line in item["clippedLinesXY"]):
                nearby[item["sourceId"]] = item["reportedRamps"]
    return [dict(sourceId=k, reportedRamps=v) for k, v in sorted(nearby.items())]


def evaluate(record, axis, length, depth, nav, index, barriers, width):
    if depth is not None and depth < width:
        return "narrow-marking"
    center = np.asarray(record["worldXY"])
    reach = length/2 + APPROACH
    probe = LineString([center-axis*reach, center+axis*reach])
    window = probe.buffer(width/2)
    x0, y0, x1, y1 = window.bounds
    i, j = tile_at(x0, y0)
    k, l = tile_at(x1, y1)
    sectors = [tile_id(x, y) for x in range(i, k+1) for y in range(j, l+1)]
    trees = {sid: index(sid) for sid in sectors if sid in nav}
    if not trees:
        return "missing-navigation"
    road = coverage(trees, "road", window)
    if not road.contains(Point(center)):
        return "no-road-at-center"
    span = road.intersection(probe)
    if span.geom_type != "LineString" or span.length < 2:
        return "divided-or-ambiguous-road"
    walk = coverage(trees, "sidewalk", window)
    ends = []
    for sign, curb in zip((-1, 1), (span.coords[0], span.coords[-1])):
        distance = sign * (np.subtract(curb, center) @ axis)
        if distance <= 0 or abs(distance-length/2) > APPROACH-width/2:
            return "curb-mismatch"
        ray = LineString([center + sign*axis*(distance+width/2), center + sign*axis*reach])
        hit = landing(trees, ray)
        if not hit or not walk.covers(Point(hit[1]).buffer(width/2)):
            return "missing-landing"
        ends.append(hit)
    (a, start), (b, end) = ends
    path = LineString([start, end])
    if not road.union(walk).covers(path.buffer(width/2)):
        return "unsupported-corridor"
    if barriers.blocked(np.array([path], dtype=object)):
        return "obstructed"
    record.update(a=a, b=b, pathXY=[start, end], lengthM=round(path.length, 3),
                  rampEvidence=[ramp_evidence(nav, trees, p) for p in (start, end)],
                  accessibility="unknown")


def proposals(props, nav):
    # The municipal feed often contains A/B and B/A rows at the same point.
    # Keep provenance from both directions but evaluate their geometry once.
    unique = {}
    rows = []
    for sid, data in sorted(props.items()):
        for row, axis, length, depth in candidates(sid, data, nav.get(sid, {})):
            if depth is None:
                key = (*row["worldXY"], *axis, length)
                if key in unique:
                    unique[key]["junctionIds"].extend(row["junctionIds"])
                    continue
                unique[key] = row
            rows.append((row, axis, length, depth))
    return sorted(rows, key=lambda item: (item[3] is None, item[0]["id"]))


def crossings(root, tiles, props, nav, blocked, barriers, width):
    by_id = {t["id"]: t for t in tiles}

    @lru_cache(maxsize=9)
    def index(sid):
        return surface_index(root, by_id[sid], nav[sid], blocked[sid])

    signals = sorted((s for data in props.values() for s in data.get("evidenceSites", [])
                      if s["kind"] == "traffic-signal-site"), key=lambda s: s["id"])
    available, review = [], []
    rows = proposals(props, nav)
    paths = geo.STRtree([LineString([row["worldXY"]-axis*length/2, row["worldXY"]+axis*length/2])
                         for row, axis, length, _ in rows])
    selected = {}
    for i, (row, axis, length, depth) in enumerate(rows):
        reason = evaluate(row, axis, length, depth, nav, index, barriers, width)
        if reason:
            review.append(dict(row, reason=reason))
            continue
        # Reviewed geometry takes priority. Never use an inferred alternative
        # through a held marking or stack near-identical crossing corridors.
        path = LineString(row["pathXY"])
        neighbors = paths.query(path, predicate="dwithin", distance=width+APPROACH)
        conflict = False
        for j in neighbors:
            if j == i or (j not in selected and rows[j][3] is None):
                continue
            if path.distance(selected.get(j, paths.geometries[j])) < width:
                conflict = True
                break
        if conflict:
            review.append(dict(row, reason="conflicting-crossing"))
            continue
        selected[i] = path
        available.append(row)
    return controls(available, review, signals)


def controls(available, review, signals):
    """Require one-to-one signal matches. Never export a live walk phase."""
    matches = []
    for row in available:
        nearby = [s for s in signals if math.dist(s["worldXY"], row["worldXY"]) <=
                  (SIGNAL_MATCH if s["siteType"] == "crossing" else 18)]
        row["nearbyJunctionSignals"] = [s["id"] for s in nearby if s["siteType"] == "junction"]
        matches.append([s["id"] for s in nearby if s["siteType"] == "crossing"])
    counts = Counter(s for group in matches for s in group)
    matched = set()
    accepted = []
    for row, control in zip(available, matches):
        if len(control) > 1 or (control and counts[control[0]] != 1):
            review.append(dict(row, reason="ambiguous-signal"))
            continue
        matched.update(control)
        row.update(signalId=control[0] if control else None,
                   control="pedestrian-signal" if control else "unknown",
                   requiresTrafficGap=True)
        accepted.append(row)
    for signal in signals:
        if signal["siteType"] == "crossing" and signal["id"] not in matched:
            review.append(dict(id=signal["id"], worldXY=signal["worldXY"], basis="signal-site",
                               reason="no-unique-crossing-geometry"))
    return accepted, review
