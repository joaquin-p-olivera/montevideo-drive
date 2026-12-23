"""Export regional sidewalk navigation meshes and separate accessibility evidence."""
from collections import defaultdict
import json

import mapbox_earcut as earcut
import numpy as np
import shapely
from shapely.geometry import Point, box, shape
from shapely.ops import nearest_points

from regional_props_spatial import radius
import regional_urban as urban
import regional_wfs as wfs
import world_grid as grid
from regional_props_pedestrian import WIDTH


def approaches(reference):
    """Protect both ends of reviewed zebras, including those just outside the batch."""
    path = reference / "crosswalks.json"
    disks = []
    if path.exists():
        for x, y, dx, dy, length, depth in json.loads(path.read_text())["zebras"]:
            for sign in (-1, 1):
                end = Point(x + sign*dx*length/2, y + sign*dy*length/2)
                disks.append(end.buffer(depth/2))
    return shapely.union_all(disks)


def layer(folder, key):
    if not (folder / (key+".geojson")).exists():
        return "unavailable", []
    data = wfs.read_layer(folder, key)
    return data.get("availability", "available"), sorted(data["features"], key=lambda f: f["id"])


def survey(folder, areas, walks):
    availability, ramps = layer(folder, "accessibility")
    junction_status, junctions = layer(folder, "crossings")
    sites = {sid: dict(surveyStatus=availability, junctionStatus=junction_status,
                       rampSegments=[], junctions=[]) for sid in areas}
    bounds = {sid: box(*a["meta"]["bounds"]) for sid, a in areas.items()}
    for feature in ramps:
        geometry = shape(feature["geometry"])
        props = feature["properties"]
        # NUM_RAM describes the entire surveyed segment, never a point.
        count = props.get("NUM_RAM")
        if not isinstance(count, int) or count < 0:
            count = 0 if props.get("RAMPAS") == 0 else None
        for sid, tile in bounds.items():
            if not geometry.intersects(tile):
                continue
            lines = [list(line.coords) for line in urban.line_parts(geometry.intersection(tile)) if line.length]
            if lines:
                sites[sid]["rampSegments"].append(dict(sourceId=feature["id"], segment=props.get("ID_VEREDA"),
                                                       reportedRamps=count, clippedLinesXY=lines))
    for feature in junctions:
        props = feature["properties"]
        if props.get("cod_nombre_via_ini") == props.get("cod_nombre_via_fin"):
            continue
        point = shape(feature["geometry"])
        if point.geom_type != "Point" or point.is_empty:
            continue
        owner = grid.tile_id(*grid.tile_at(point.x, point.y))
        if owner not in areas:
            continue
        # A street intersection locates nearby sidewalk corners. It supplies
        # neither a zebra nor an exact curb cut or a road traversal edge.
        corners = []
        for part in urban.polygon_parts(walks.intersection(point.buffer(18))):
            if part.area > 1:
                corner = nearest_points(point, part)[1]
                corners.append([corner.x, corner.y])
        sites[owner]["junctions"].append(dict(sourceId=feature["id"], worldXY=[point.x, point.y],
                                              candidateCornersXY=sorted(corners)))
    return sites


def mesh(surface, area):
    """Use shared edge indices for connectivity. Vertex-only contact is impassable."""
    bounds = area["meta"]["bounds"]
    w, s = bounds[:2]
    clip = surface.intersection(box(*bounds))
    polygons = shapely.normalize(shapely.set_precision(clip, .001))
    vertices, triangles = [], []
    for poly in urban.polygon_parts(polygons):
        if poly.area < .001:
            continue
        xy, ends = urban.rings2d(poly)
        mm = np.rint((xy - [w, s])*1000).astype(np.int64)
        faces = earcut.triangulate_float64(mm.astype(float), ends).reshape(-1, 3)
        corners = mm[faces]
        a, b, c = corners[:, 0], corners[:, 1], corners[:, 2]
        twice = (b[:, 0]-a[:, 0])*(c[:, 1]-a[:, 1]) - (c[:, 0]-a[:, 0])*(b[:, 1]-a[:, 1])
        if abs(np.abs(twice).sum()/2e6 - poly.area) > 1e-5:
            raise ValueError("Incomplete pedestrian triangulation")
        valid = twice != 0
        # Validate in integer coordinates before exporting. An area sum alone
        # cannot tell whether a face crosses an obstacle hole.
        rings = np.split(mm, ends[:-1])
        region = shapely.Polygon(rings[0], rings[1:])
        shapely.prepare(region)
        if not shapely.covers(region, shapely.polygons(corners[valid])).all():
            raise ValueError("Pedestrian triangle outside its walkable region")
        triangles.extend((faces[valid] + len(vertices)).tolist())
        vertices.extend(mm.tolist())
    edges = defaultdict(list)
    for i, face in enumerate(triangles):
        for a, b in zip(face, face[1:]+face[:1]):
            edges[min(a, b), max(a, b)].append(i)
    borders = []
    for (a, b), owners in sorted(edges.items()):
        if len(owners) > 2:
            raise ValueError("Non-manifold pedestrian mesh")
        if len(owners) == 1:
            for axis in (0, 1):
                value = vertices[a][axis]
                if value == vertices[b][axis] and value in (0, grid.SIZE*1000):
                    side = (("west", "east"), ("south", "north"))[axis][value != 0]
                    borders.append([side, owners[0], a, b])
    return dict(schemaVersion=1, clearWidthM=WIDTH, verticesLocalMm=vertices,
                triangles=triangles, borderEdges=borders)


def connect(tiles):
    """Link only positive-length overlaps between opposite tile edges in this package."""
    sides = defaultdict(list)
    for sid, mesh_data in tiles.items():
        mesh_data["portals"] = []
        for side, triangle, a, b in mesh_data["borderEdges"]:
            axis = 1 if side in ("west", "east") else 0
            start, end = sorted(mesh_data["verticesLocalMm"][i][axis] for i in (a, b))
            sides[sid, side].append((triangle, start, end))
    for sid, mesh_data in tiles.items():
        x, y = map(int, sid[1:].split("_y"))
        for side, opposite, other in (("east", "west", grid.tile_id(x+1, y)),
                                      ("north", "south", grid.tile_id(x, y+1))):
            for first, a, b in sides[sid, side]:
                for second, c, d in sides[other, opposite]:
                    lo, hi = max(a, c), min(b, d)
                    if hi <= lo:
                        continue
                    mesh_data["portals"].append([side, first, other, second, lo, hi])
                    tiles[other]["portals"].append([opposite, second, sid, first, lo, hi])
    for data in tiles.values():
        data["portals"].sort()


def export(surface, areas, evidence, walks, folder):
    sites = survey(folder, areas, walks)
    result = {}
    for sid, area in areas.items():
        nav = mesh(surface, area)
        nav.update(sites[sid])
        if nav["surveyStatus"] == "available" and not nav["rampSegments"]:
            nav["surveyStatus"] = "no-observations"
        nav["reviewedCrossings"] = sorted(i["id"] for i in evidence[sid] if i["kind"] == "crosswalk-evidence")
        result[sid] = nav
    connect(result)
    return result


def verify_clearance(routes, areas, geometry, instances, halo):
    """Recheck exported triangles in world space against the actual footprints."""
    # Index individual sidewalk rings. Computing the distance to a single
    # citywide road polygon for every triangle is needlessly expensive.
    walks = geometry.walks.difference(geometry.road)
    shapely.prepare(walks)
    barriers = shapely.STRtree([*shapely.get_parts(walks.boundary),
                                *shapely.get_parts(geometry.buildings)])
    objects = [(item, Point(item["worldPosition"][:2])) for batch in instances.values() for item in batch]
    objects.extend(halo)
    points = np.asarray([p for _, p in objects], dtype=object)
    radii = np.asarray([radius(item) for item, _ in objects])
    index = shapely.STRtree(points)
    minimum = WIDTH / 2
    for sid, nav in routes.items():
        if not nav["triangles"]:
            continue
        xy = np.asarray(nav["verticesLocalMm"])/1000 + areas[sid]["meta"]["origin"][:2]
        faces = shapely.polygons(xy[np.asarray(nav["triangles"])])
        if (not shapely.covers(walks, faces).all()
                or barriers.query(faces, predicate="dwithin", distance=minimum).size):
            raise ValueError(f"{sid}: insufficient sidewalk or building clearance")
        if len(points):
            a, b = index.query(faces, predicate="dwithin", distance=minimum+radii.max())
            if (shapely.distance(faces[a], points[b]) < minimum+radii[b]).any():
                raise ValueError(f"{sid}: insufficient obstacle clearance")
