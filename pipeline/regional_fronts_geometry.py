"""Find road-facing rectangles supported by the actual regional GLB wall triangles."""
from collections import Counter
from functools import lru_cache

import numpy as np
import shapely as geo

import facade_photos
import regional_mapillary as survey
import regional_pbr
from regional_seams import primitives
from regional_world import digest, encoded, require

RANGE = 25.
PLANE = .025
MIN_HEIGHT = 2.5


def first_contact(tree, rays, starts):
    distances = np.full(len(rays), np.inf)
    rows, shapes = tree.query(rays, predicate="intersects")
    if len(rows):
        hits = geo.intersection(rays[rows], tree.geometries[shapes])
        values = geo.distance(starts[rows], hits)
        # Ambiguous contact (degenerate triangles) cannot establish a sight line.
        np.minimum.at(distances, rows, np.where(np.isfinite(values), values, 0.))
    return distances


def visible(segments, roads, obstacles):
    """Same three sight lines as regional_mapillary.frontage, batched per tile."""
    if not segments:
        return []
    _, a, b, n = map(np.asarray, zip(*segments))
    p = a[:, None] + (b-a)[:, None] * np.array([.25, .5, .75])[None, :, None]
    start = (p + n[:, None]*.05).reshape(-1, 2)
    end = (p + n[:, None]*RANGE).reshape(-1, 2)
    rays = geo.linestrings(np.stack([start, end], axis=1))
    points = geo.points(start)
    street = first_contact(roads, rays, points)
    clear = (street > 0) & (street < first_contact(obstacles, rays, points))
    return clear.reshape(-1, 3).sum(axis=1) >= 2


def supported(segment, mesh, origin):
    """Fit an inscribed rectangle, avoiding stepped roofs, holes and off-plane returns."""
    vertices, faces = mesh
    _, a, b, normal = segment
    width = float(np.linalg.norm(b-a))
    xy = vertices[:, [0, 2]].astype(float) * [1., -1.] + (origin[:2]-a)
    ground = float(vertices[:, 1].min())
    distance = np.abs(xy @ normal)
    along = xy @ ((b-a)/width)
    eligible = ((distance[faces].max(axis=1) <= PLANE) &
                (along[faces].min(axis=1) < width) & (along[faces].max(axis=1) > 0))
    if not eligible.any():
        return None
    indices = faces[eligible]
    coordinates = np.column_stack([along, vertices[:, 1].astype(float)-ground])
    triangles = geo.polygons(coordinates[indices])
    surface = geo.union_all(triangles[geo.area(triangles) > 1e-7])
    if surface.is_empty:
        return None
    # Allow centimetre-scale rounding at the footprint ends. Interior holes stay blocking.
    def fits(h):
        return surface.covers(geo.box(.02, .01, width-.02, h))

    if not fits(MIN_HEIGHT):
        return None
    low, high = int(MIN_HEIGHT*100), int(surface.bounds[3]*100)+1
    while high-low > 1:
        mid = (low+high)//2
        if fits(mid/100):
            low = mid
        else:
            high = mid
    return {"baseM": round(ground, 4), "heightM": low/100,
            "planeErrorM": round(float(distance[indices].max()), 5)}


class Scene:
    def __init__(self, root, tiles, buildings):
        self.root = root
        self.tiles = sorted(tiles, key=lambda t: t["id"])
        self.buildings = buildings
        self.bounds = geo.STRtree([geo.box(*t["bounds"]) for t in self.tiles])
        self.ids = sorted(buildings)
        self.obstacles = geo.STRtree([buildings[k][1] for k in self.ids])
        self.footprints = [digest(buildings[k][1].wkb) for k in self.ids]
        # Local to this build. Reuse nearby road triangulations without keeping a city in RAM.
        self.roads = lru_cache(maxsize=16)(self._roads)

    def _roads(self, i):
        tile = self.tiles[i]
        road = primitives((self.root / tile["assets"]["streets"]["path"]).read_bytes()).get("road")
        if road is None:
            return np.empty(0, dtype=object)
        vertices, faces = road
        xy = vertices[:, [0, 2]].astype(float) * [1., -1.] + tile["bounds"][:2]
        return geo.polygons(xy[faces])

    def dependencies(self, tile, recipe):
        # Owned footprints may extend outside the tile. Include the whole ray envelope.
        ids = sorted(tile["buildingIds"])
        extent = geo.total_bounds([geo.box(*tile["bounds"])] + [self.buildings[i][1] for i in ids])
        area = geo.box(*(extent + [-RANGE, -RANGE, RANGE, RANGE]))
        nearby = sorted(self.bounds.query(area))
        blockers = sorted(self.obstacles.query(area))
        key = digest(encoded([recipe, tile["id"], tile["origin"], ids,
                              tile["assets"]["buildings"]["sha256"], tile["metadata"]["urban"]["sha256"],
                              [(self.ids[i], self.footprints[i]) for i in blockers],
                              [(self.tiles[i]["id"], self.tiles[i]["bounds"],
                                self.tiles[i]["assets"]["streets"]["sha256"]) for i in nearby]]))
        return key, nearby

    def inspect(self, tile, nearby):
        meshes = primitives((self.root / tile["assets"]["buildings"]["path"]).read_bytes())
        ids = sorted(tile["buildingIds"])
        require(sorted(meshes) == ids, "Missing owner mesh")
        segments = facade_photos.walls([self.buildings[i][1] for i in ids])
        roads = geo.STRtree(np.concatenate([self.roads(i) for i in nearby]))
        rows = {key: {"id": key, "fronts": [], "excluded": Counter()} for key in ids}
        for segment, facing in zip(segments, visible(segments, roads, self.obstacles), strict=True):
            index, a, b, normal = segment
            bid = ids[index]
            row = rows[bid]
            wid = survey.wall_key(bid, segment)
            if not facing:
                reason = "no-clear-road"
            elif wid in regional_pbr.EXCLUDED:
                reason = regional_pbr.EXCLUDED[wid]
            elif self.buildings[bid][0]["quality"]["reviewRequired"]:
                reason = "geometry-review"
            else:
                fit = supported(segment, meshes[bid], tile["origin"])
                if fit:
                    # Canonical endpoints are sorted for identity. The local +X of a
                    # module must point right when seen from the street, even on CW rings.
                    ends = np.round([a, b], 3).tolist()
                    if np.dot([b[1]-a[1], a[0]-b[0]], normal) < 0:
                        ends.reverse()
                    row["fronts"].append({"wallId": wid, "endpoints": sorted(ends),
                                          "reverseAlong": ends != sorted(ends), **fit})
                    continue
                reason = "insufficient-mesh-support"
            row["excluded"][reason] += 1
        return list(rows.values())
