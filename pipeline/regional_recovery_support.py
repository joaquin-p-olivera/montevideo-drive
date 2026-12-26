"""Resolve incomplete building support against neighboring certified sectors."""
from functools import lru_cache

import numpy as np
import shapely as sh

from regional_campaign_navigation import projected
from regional_campaign_terrain import terrain_grid
from regional_recovery_geometry import extrude, solid
from regional_rivera import BOUNDARY_BAND_M
from regional_seams import primitives
from regional_urban import sample_height
from regional_world import digest, require
from world_grid import tile_at, tile_bounds, tile_id


def context(city, world):
    """Read only intersected owners and keep a bounded per-export cache."""
    tiles = {t["id"]: t for t in world["tiles"]}

    @lru_cache(maxsize=16)
    def load(sid):
        if sid not in tiles:
            return None
        tile = tiles[sid]
        source = tile["assets"]["streets"]
        data = (city/source["path"]).read_bytes()
        require(digest(data) == source["sha256"], "Damaged street mesh")
        layers = primitives(data)
        return dict(meta=tile, layers=layers, road=projected(layers.get("road"), tile["origin"]))

    def support(sid, building=True):
        entry = load(sid)
        if entry is not None and building and "h" not in entry:
            tile = tiles[sid]
            entry["h"] = terrain_grid(city, tile)
            entry["sidewalk"] = projected(entry["layers"].get("sidewalk"), tile["origin"])
        return entry

    return support


def owners(polygon):
    x, y, east, north = polygon.bounds
    left, bottom = tile_at(x, y)
    right, top = tile_at(east, north)
    return [tile_id(i, j) for i in range(left, right+1) for j in range(bottom, top+1)
            if polygon.intersection(sh.box(*tile_bounds(i, j))).area > 0]


def samples(points, areas):
    """Avoid clamping across tile edges. Require consistent shared samples."""
    z = np.full(len(points), np.nan)
    for area in areas:
        x, y, east, north = area["meta"]["bounds"]
        mask = ((points[:, 0] >= x) & (points[:, 0] <= east) &
                (points[:, 1] >= y) & (points[:, 1] <= north))
        values = sample_height(area, points[mask])
        shared = np.isfinite(z[mask]) & np.isfinite(values)
        if np.any(abs(z[mask][shared]-values[shared]) > .005):
            return None
        z[mask] = np.where(np.isfinite(values), values, z[mask])
    return z if np.isfinite(z).all() else None


def trim(polygon, obstacles):
    """Keep a continuous outline and all holes. Only trim shallow edge incursions."""
    hits = [g for g in obstacles if polygon.intersection(g).area > 0]
    if not hits or any(polygon.buffer(-.25).intersects(g) for g in hits):
        return None
    cut = polygon.difference(sh.union_all(hits))
    if (cut.geom_type != "Polygon" or not cut.is_valid or len(cut.interiors) != len(polygon.interiors)
            or cut.area < max(4, polygon.area*.98)):
        return None
    return cut


def supported_solid(polygon, height, owner, neighbors, support):
    """Retain the original pass and give deferred owners a terrain-following base."""
    home = support(owner)
    obstacles = [*neighbors, home["road"], home["sidewalk"]]
    part, reason = solid(polygon, height, home, obstacles)
    info = dict(initialReason=reason, supportTiles=[owner], trimmedM2=0., areaM2=polygon.area)
    if reason and reason not in ("needs-neighbor-terrain", "unsupported-ground", "footprint-conflict"):
        return None, reason, info
    if reason == "needs-neighbor-terrain":
        info["supportTiles"] = owners(polygon)
    areas = [support(sid) for sid in info["supportTiles"]]
    if any(area is None for area in areas):
        info["missingTiles"] = [sid for sid, area in zip(info["supportTiles"], areas) if area is None]
        return None, "needs-neighbor-terrain", info
    for area in areas:
        if area is not home:
            obstacles.extend([area["road"], area["sidewalk"]])
    if part is None:
        interior = polygon.buffer(-BOUNDARY_BAND_M)
        if any(interior.intersection(g).area > 0 for g in obstacles):
            info["conflictM2"] = float(sh.union_all([polygon.intersection(g) for g in obstacles]).area)
            cut = trim(polygon, obstacles)
            if cut is None:
                return None, "footprint-conflict", info
            info.update(trimmedM2=polygon.area-cut.area, areaM2=cut.area)
            polygon = cut
    # Check the full perimeter at the terrain grid pitch, even for legacy previews.
    dense = sh.orient_polygons(sh.segmentize(polygon, 2.))
    points = np.array([xy for ring in (dense.exterior, *dense.interiors) for xy in list(ring.coords)[:-1]])
    ground = samples(points, areas)
    if ground is None:
        return part, None if part else "unsupported-ground", info
    top = float(np.median(ground)+height) if part is None else float(part["v"][:, 1].max())
    clearance = float(top-ground.max())
    info.update(reliefM=float(np.ptp(ground)), minWallM=clearance, groundSamples=len(points))
    if part is not None:
        return part, None, info
    if clearance < max(2., height/2) or np.ptp(ground) > min(4., height):
        return None, "insufficient-clearance", info
    if len(set(map(tuple, points))) != len(points):
        return None, "touching-rings", info
    return extrude(dense, home["meta"]["origin"], ground, top), None, info
