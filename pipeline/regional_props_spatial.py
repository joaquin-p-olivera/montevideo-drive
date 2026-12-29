"""Conservative ground clearances and local sidewalk repairs in EPSG:5382."""
from collections import defaultdict
import math

import shapely
from shapely.geometry import LineString, box
from shapely.ops import nearest_points

import world_grid as grid

# Enclose the preview footprint at any heading. Only the trunk or post
# occupies the ground under vegetation and overhead lamp arms.
RADII = {"lamp": .10, "container": .98, "bus_stop": .16, "bike_rack": .39}
MAX_RADIUS = 1.58  # Bus shelter
VEGETATION = ("tree", "palm")
MAX_MOVE = {"tree": 2.5, "palm": 2.5, "lamp": 2.5, "container": 2.5,
            "bus_stop": 3.5, "bike_rack": 2.5}


def radius(item):
    kind = item["kind"]
    if kind in VEGETATION:
        return max(.15, .065 * item.get("radiusM", 0.))
    if kind == "bus_stop" and item.get("shelter") and not item.get("shelterWithheld"):
        return MAX_RADIUS
    return RADII[kind]


def separation(a, b):
    if a["kind"] in VEGETATION and b["kind"] in VEGETATION:
        return .95
    return max(.35 if a["kind"] == b["kind"] else 0., radius(a) + radius(b))


class Occupancy:
    """Mutable spatial index for deterministic reservations, including the halo."""
    def __init__(self):
        self.cells = defaultdict(list)

    @staticmethod
    def cell(point):
        return math.floor(point.x / 8), math.floor(point.y / 8)

    def add(self, item, point):
        self.cells[self.cell(point)].append((item, point))

    def nearby(self, point):
        # A move plus two radii spans less than one eight-metre cell.
        x, y = self.cell(point)
        for i in range(x - 1, x + 2):
            for j in range(y - 1, y + 2):
                yield from self.cells.get((i, j), ())

    def conflict(self, item, point):
        for other, q in self.nearby(point):
            if point.distance(q) < separation(item, other):
                return other
        return None


def building_conflict(geometry, item, point):
    return bool(shapely.dwithin(geometry.buildings, point, max(.15, radius(item)) - 1e-6))


def clear_sidewalk(geometry, item, point):
    r = max(.20, radius(item))
    return (geometry.walks.covers(point)
            and not shapely.dwithin(geometry.walk_boundary, point, r - 1e-6)
            and not shapely.dwithin(geometry.road, point, r - 1e-6)
            and not building_conflict(geometry, item, point))


def unobstructed(source, point, buildings, road):
    """Allow leaving an initial conflict, never crossing another barrier."""
    path = LineString([source, point])
    for obstacle in (buildings, road):
        contact = path.intersection(obstacle)
        if not contact.is_empty and (not contact.covers(source) or contact.geom_type not in ("Point", "LineString")):
            return False
    return True


def repair(item, source, geometry, occupancy):
    """Find the closest supported sidewalk position, or explain why none is safe."""
    limit = MAX_MOVE[item["kind"]]
    r = max(.20, radius(item))
    tile = grid.tile_at(source.x, source.y)
    extent = limit + r + .1
    window = box(source.x - extent, source.y - extent, source.x + extent, source.y + extent)
    walks = geometry.walks.intersection(window)
    if walks.is_empty:
        return None, "no-nearby-sidewalk"
    buildings = geometry.buildings.intersection(window)
    road = geometry.road.intersection(window)
    # Radii already round up the model dimensions. Check exact distances
    # below because buffer arcs are polygonal approximations.
    safe = walks.buffer(-r).difference(buildings.buffer(r)).difference(road.buffer(r))
    for other, point in occupancy.nearby(source):
        if item["kind"] == other["kind"] and math.dist(item["sourcePosition"], other["sourcePosition"]) < .35:
            return None, "possible-duplicate-source"
        if source.equals(point) and clear_sidewalk(geometry, item, source):
            return None, "ambiguous-coincident-props"
        gap = separation(item, other)
        if source.distance(point) <= limit + gap + .02:
            safe = safe.difference(point.buffer(gap + .02))
    options = []
    for polygon in shapely.get_parts(safe):
        if polygon.area <= 0:
            continue
        point = nearest_points(source, polygon)[1]
        shift = source.distance(point)
        if not 0 < shift <= limit or grid.tile_at(point.x, point.y) != tile:
            continue
        if (clear_sidewalk(geometry, item, point) and not occupancy.conflict(item, point)
                # The search window may clip or split a barrier at its edge.
                # Test the final path against the same geometry used by certification.
                and unobstructed(source, point, geometry.buildings, geometry.road)):
            options.append((shift, point))
    if not options:
        return None, "no-safe-local-placement"
    options.sort(key=lambda option: option[0])
    if len(options) > 1 and options[1][0] - options[0][0] <= .10:
        return None, "ambiguous-sidewalk"
    return options[0][1], None
