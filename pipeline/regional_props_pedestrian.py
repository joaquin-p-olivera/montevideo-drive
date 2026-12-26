"""Preserve sidewalk connectivity while placing regional furniture."""
from collections import Counter
import math

import numpy as np
import shapely
from shapely.geometry import Point, box
from shapely.ops import nearest_points

import regional_props_spatial as spatial
import regional_urban as urban
import world_grid as grid

# Simulation profile in metres. Allow for the chord error in round buffers
# and millimetre rounding during mesh export.
WIDTH = 1.20
MARGIN = .605
# Window plus a shelter exclusion disk must fit the 8 m occupancy search.
WINDOW = 5.75
MAX_DISK = (spatial.MAX_RADIUS + MARGIN) / math.cos(math.pi / 32)


def exclusion(item, point):
    radius = (spatial.radius(item) + MARGIN) / math.cos(math.pi / 32)
    return point.buffer(radius, quad_segs=8)


def center_space(geometry, areas):
    """Exclude ungrounded cells before shrinking the usable surface."""
    surface = geometry.walks.difference(geometry.road).difference(geometry.buildings)
    missing = []
    for area in areas.values():
        valid = np.isfinite(area["h"])
        y, x = np.nonzero(~(valid[1:, 1:] & valid[:-1, 1:] & valid[1:, :-1] & valid[:-1, :-1]))
        if len(x):
            w, s = area["meta"]["bounds"][:2]
            x, y = w + urban.STEP*x, s + urban.STEP*y
            missing.extend(shapely.box(x, y, x+urban.STEP, y+urban.STEP))
    if missing:
        surface = surface.difference(shapely.union_all(missing))
    return surface.buffer(-MARGIN)


def cuts_passage(parts, disk):
    """Test local through movement, even on a block that loops around outside."""
    for part, boundary in parts:
        if not part.intersects(disk):
            continue
        # A pocket contained entirely inside the window is not a through path.
        survivors = urban.polygon_parts(part.difference(disk))
        exits = sum(p.intersects(boundary) for p in survivors)
        if exits > 1:
            return True
    return False


def alternatives(item, point, geometry, neighbors, area):
    """Probe the safe sidewalk margins in increasing order of source distance."""
    source = Point(item["sourcePosition"])
    limit = spatial.MAX_MOVE[item["kind"]]
    r = max(.20, spatial.radius(item))
    w, s, e, n = area["meta"]["bounds"]
    window = source.buffer(limit+r+.1).envelope
    safe = geometry.walks.intersection(window).buffer(-r)
    for barrier in (geometry.buildings, geometry.road):
        safe = safe.difference(barrier.intersection(window).buffer(r))
    safe = safe.intersection(box(w, s, e, n)).intersection(source.buffer(limit))
    for other, q in neighbors:
        gap = spatial.separation(item, other)
        if source.distance(q) < limit + gap + .02:
            safe = safe.difference(q.buffer(gap + .02))
    options = set()
    for polygon in urban.polygon_parts(safe):
        for ring in (polygon.exterior, *polygon.interiors):
            options.add(nearest_points(source, ring)[1].coords[0])
            # Include the opposite margin, and sample along curving sidewalks.
            for xy in shapely.get_coordinates(shapely.segmentize(ring, .4)):
                options.add(tuple(xy))
    for xy in sorted(options, key=lambda v: (math.dist(v, item["sourcePosition"]), v)):
        q = Point(xy)
        if not (w <= q.x < e and s <= q.y < n and source.distance(q) <= limit and q.distance(point) < WINDOW-MAX_DISK):
            continue
        if not spatial.clear_sidewalk(geometry, item, q):
            continue
        if not spatial.unobstructed(source, q, geometry.buildings, geometry.road):
            continue
        if any(q.distance(p) < spatial.separation(item, other) for other, p in neighbors):
            continue
        if math.isfinite(urban.sample_height(area, np.asarray([xy]))[0]):
            yield q


def rearrange(instances, halo, geometry, areas, approaches, relocate):
    """Reserve fixed evidence first, then check each preview against the remaining routes."""
    space = center_space(geometry, areas)
    parts = shapely.STRtree(list(urban.polygon_parts(space)))
    reserved = []
    obstacles = spatial.Occupancy()
    for item, point in halo:
        reserved.append(exclusion(item, point))
        obstacles.add(item, point)

    def priority(item):
        movable = item["kind"] in spatial.RADII and item["evidence"] == "municipal-inventory"
        return movable, bool(item.get("spatialCorrection")), item["id"]

    inventory = sorted((i for batch in instances.values() for i in batch), key=priority)
    points = [Point(i["worldPosition"][:2]) for i in inventory]
    future = shapely.STRtree(points)
    decisions, withheld = [], []
    for index, item in enumerate(inventory):
        point = points[index]
        disk = exclusion(item, point)
        window = point.buffer(WINDOW).envelope
        nearby = list(obstacles.nearby(point))
        # The occupancy grid is sufficient for model collisions. A larger
        # window is needed for the combined pedestrian exclusion disks.
        blocked = [exclusion(other, q) for other, q in nearby if window.distance(q) <= MAX_DISK]
        local = shapely.union_all([parts.geometries[j].intersection(window) for j in parts.query(window)])
        if blocked:
            local = local.difference(shapely.union_all(blocked))
        paths = [(p, window.boundary) for p in urban.polygon_parts(local) if p.intersects(window.boundary)]
        entrance = disk.intersects(approaches)
        if entrance or cuts_passage(paths, disk):
            movable, estimated, _ = priority(item)
            decision = dict(id=item["id"], owner=item["owner"], kind=item["kind"],
                            reason="crossing-approach" if entrance else "sidewalk-blockage",
                            previousXY=list(point.coords[0]), action="retained-obstacle")
            if movable:
                neighbors = nearby + [(inventory[j], points[j]) for j in future.query(point.buffer(8).envelope)
                                      if j > index]
                for q in alternatives(item, point, geometry, neighbors, areas[item["owner"]]):
                    proposed = exclusion(item, q)
                    if proposed.intersects(approaches) or cuts_passage(paths, proposed):
                        continue
                    if relocate(item, q) is False:
                        continue
                    decision.update(action="relocated", correctedXY=list(q.coords[0]))
                    point, disk = q, proposed
                    break
                else:
                    if estimated:
                        decision["action"] = "withheld-estimate"
                        withheld.append(dict(item, reason=decision["reason"]))
                        instances[item["owner"]].remove(item)
            if decision["action"] == "retained-obstacle":
                item.setdefault("reviewReason", decision["reason"])
            decisions.append(decision)
            if decision["action"] == "withheld-estimate":
                continue
        obstacles.add(item, point)
        reserved.append(disk)

    free = space.difference(shapely.union_all(reserved)) if reserved else space
    summary = dict(clearWidthM=WIDTH, conflicts=len(decisions),
                   byAction=dict(Counter(d["action"] for d in decisions)))
    return free, summary, decisions, withheld
