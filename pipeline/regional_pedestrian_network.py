"""Join immutable sidewalk meshes when composing validated regional packages."""
from collections import defaultdict

import numpy as np
import shapely as geo
from shapely.geometry import Point, shape

from regional_pedestrian_crossings import crossings
from regional_props_spatial import radius
from regional_world import index_of, require
from world_grid import SIZE, tile_id

WIDTH = 1.20
SIDES = (("west", "east"), ("south", "north"))


class Components:
    """Union by size, first within one tile and then across exit triangles."""
    def __init__(self, count):
        self.parents = [-1] * count
        self.count = count

    def root(self, i):
        while self.parents[i] >= 0:
            i = self.parents[i]
        return i

    def join(self, a, b):
        a, b = self.root(a), self.root(b)
        if a == b:
            return
        if self.parents[a] > self.parents[b]:
            a, b = b, a
        self.parents[a] += self.parents[b]
        self.parents[b] = a
        self.count -= 1


class Barriers:
    """Recheck the composed scene, including objects owned by other regions."""
    def __init__(self, props, footprints):
        self.buildings = geo.STRtree([shape(f["geometry"]) for batch in footprints.values()
                                      for f in batch["features"]])
        objects = [item for p in props.values() for item in p["instances"]]
        self.points = geo.STRtree([Point(item["worldPosition"][:2]) for item in objects])
        self.radii = np.array([radius(item) for item in objects])

    def blocked(self, geometries):
        hits, _ = self.buildings.query(geometries, predicate="dwithin", distance=WIDTH/2)
        blocked = set(hits.tolist())
        if self.radii.size:
            a, b = self.points.query(geometries, predicate="dwithin", distance=WIDTH/2+self.radii.max())
            distance = geo.distance(geometries[a], self.points.geometries[b])
            blocked.update(a[distance <= WIDTH/2+self.radii[b]].tolist())
        return blocked


def inspect_mesh(sid, nav, origin, barriers):
    """Recover shared edges from indexed faces. Never follow source portal pointers."""
    vertices, faces = nav["verticesLocalMm"], nav["triangles"]
    limit = SIZE * 1000
    require(nav["schemaVersion"] == 1 and nav["clearWidthM"] == WIDTH,
            f"{sid}: incompatible pedestrian profile")
    require(all(len(v) == 2 and all(type(n) is int and 0 <= n <= limit for n in v)
                for v in vertices), f"{sid}: invalid pedestrian vertices")
    owners = defaultdict(list)
    for i, face in enumerate(faces):
        require(len(face) == 3 and all(type(n) is int and 0 <= n < len(vertices) for n in face),
                f"{sid}: invalid pedestrian face")
        (x, y), (u, v), (w, z) = (vertices[n] for n in face)
        require((u-x)*(z-y) > (w-x)*(v-y), f"{sid}: invalid pedestrian winding")
        for a, b in zip(face, face[1:] + face[:1]):
            owners[min(a, b), max(a, b)].append((i, a < b))

    blocked = set()
    if faces:
        xy = np.asarray(vertices)/1000 + origin[:2]
        blocked = barriers.blocked(geo.polygons(xy[np.asarray(faces)]))
    groups = Components(len(faces))
    borders = []
    intervals = defaultdict(list)
    for (a, b), refs in owners.items():
        i, forward = refs[0]
        if len(refs) > 1:
            require(len(refs) == 2 and refs[1][1] != forward, f"{sid}: non-manifold pedestrian mesh")
            j = refs[1][0]
            if i not in blocked and j not in blocked:
                groups.join(i, j)
            continue
        for axis, sides in enumerate(SIDES):
            value = vertices[a][axis]
            if value == vertices[b][axis] and value in (0, limit):
                side = sides[value == limit]
                borders.append([side, i, a, b])
                if i not in blocked:
                    lo, hi = sorted((vertices[a][1-axis], vertices[b][1-axis]))
                    intervals[side].append((lo, hi, i))
    require(sorted(borders) == sorted(nav["borderEdges"]), f"{sid}: pedestrian border mismatch")
    for edges in intervals.values():
        edges.sort()
        require(all(a[1] <= b[0] for a, b in zip(edges, edges[1:])),
                f"{sid}: overlapping pedestrian border")
    return groups, intervals, blocked


def portals(borders):
    """Each undirected link occurs once. One long edge can meet many short edges."""
    for sid in sorted(borders):
        x, y = index_of(sid)
        for side, opposite, other in (("east", "west", tile_id(x+1, y)),
                                      ("north", "south", tile_id(x, y+1))):
            if other not in borders:
                continue
            second = borders[other][opposite]
            start = 0
            for lo, hi, a in borders[sid][side]:
                while start < len(second) and second[start][1] <= lo:
                    start += 1
                for low, high, b in second[start:]:
                    if low >= hi:
                        break
                    yield dict(a=[sid, a], b=[other, b], side=side,
                               intervalMm=[max(lo, low), min(hi, high)])


def build(root, tiles, owners, props, footprints):
    nav = {sid: p["pedestrianNavigation"] for sid, p in sorted(props.items())
           if "pedestrianNavigation" in p}
    barriers = Barriers(props, footprints)
    borders, blocked, groups = {}, {}, {}
    count = 0
    for sid, mesh in nav.items():
        groups[sid], borders[sid], blocked[sid] = inspect_mesh(sid, mesh, props[sid]["origin"], barriers)
        count += groups[sid].count - len(blocked[sid])
    links = list(portals(borders))
    accepted, review = crossings(root, tiles, props, nav, blocked, barriers, WIDTH)

    # Only the islands incident to an exit need a city-wide union. Other
    # islands still count, including disconnected fragments in the same tile.
    islands = {}
    graph = Components(count)

    def island(endpoint):
        sid, face = endpoint
        key = sid, groups[sid].root(face)
        return islands.setdefault(key, len(islands))

    def connect(edges):
        for edge in edges:
            graph.join(island(edge["a"]), island(edge["b"]))
        return graph.count

    sidewalks = connect(links)
    reviewed = connect(e for e in accepted if e["basis"] == "reviewed-zebra")
    simulation = connect(e for e in accepted if e["basis"] == "inferred-corners")
    stats = dict(sectors=len(nav), missingSectors=len(props)-len(nav),
                 triangles=sum(len(m["triangles"]) for m in nav.values()),
                 blockedTriangles=sum(map(len, blocked.values())), portals=len(links),
                 crossPackagePortals=sum(owners[p["a"][0]] != owners[p["b"][0]] for p in links),
                 tileComponents=count, sidewalkComponents=sidewalks,
                 reviewedComponents=reviewed,
                 simulationComponents=simulation, crossings=len(accepted),
                 reviewedCrossings=sum(e["basis"] == "reviewed-zebra" for e in accepted),
                 held=len(review))
    return dict(kind="regional-pedestrian-network", schemaVersion=1, clearWidthM=WIDTH,
                missingSectors=sorted(set(props)-set(nav)), stats=stats,
                blockedTriangles={sid: sorted(ids) for sid, ids in blocked.items() if ids},
                portals=links, crossings=accepted, review=review)
