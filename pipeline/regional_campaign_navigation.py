"""Recover walkable space from certified street triangles without editing frozen assets."""
from concurrent.futures import ThreadPoolExecutor
import logging

import numpy as np
import shapely as geo

import regional_pedestrian_network as network
from regional_props_spatial import MAX_RADIUS
from regional_seams import primitives
from regional_world import read, require
from world_grid import tile_id


def projected(layer, origin):
    """Use only draped faces, so gaps caused by missing ground stay unavailable."""
    if layer is None:
        return geo.Polygon()
    vertices, faces = layer
    xy = vertices[:, (0, 2)].astype(float) * [1, -1] + origin[:2]
    triangles = geo.polygons(xy[faces])
    triangles = triangles[geo.area(triangles) > 0]
    try:
        surface = geo.coverage_union_all(triangles)
        if surface.is_valid:
            return geo.set_precision(surface, .001)
    except geo.errors.GEOSException:
        pass
    return geo.union_all(triangles, grid_size=.001)


def sidewalk(root, tile):
    layers = primitives((root/tile["assets"]["streets"]["path"]).read_bytes())
    paths = projected(layers.get("sidewalk"), tile["origin"])
    return paths.difference(projected(layers.get("road"), tile["origin"]))


def reconstruct(tile, neighbors, surfaces, props, barriers):
    from regional_props_navigation import mesh
    from regional_props_pedestrian import MARGIN, exclusion

    # Include the other side before erosion to retain portals at sector boundaries.
    window = geo.box(*tile["bounds"]).buffer(1, join_style="mitre")
    walks = geo.union_all([surfaces[s].intersection(window) for s in neighbors], grid_size=.001)
    hits = barriers.query(window, predicate="intersects")
    buildings = geo.union_all(barriers.geometries[hits], grid_size=.001)
    available = walks.difference(buildings).buffer(-MARGIN)
    disks = []
    for sid in neighbors:
        for item in props[sid]["instances"]:
            point = geo.Point(item["worldPosition"][:2])
            if window.distance(point) <= MAX_RADIUS + 1:
                disks.append(exclusion(item, point))
    safe = available.difference(geo.union_all(disks))
    result = mesh(safe, {"meta": tile})
    result.update(surveyStatus="unavailable", junctions=[], rampSegments=[],
                  reviewedCrossings=[s["id"] for s in props[tile["id"]].get("evidenceSites", [])
                                     if s["kind"] == "crosswalk-evidence"])
    return result


def refresh(root, world, *, cache=None):
    tiles = {t["id"]: t for t in world["tiles"]}
    owners = {sid: r["id"] for r in world["regions"] for sid in r["tileIds"]}
    props = {sid: read(root/t["metadata"]["props"]["path"]) for sid, t in tiles.items()}
    evidence = {r["id"]: read(root/r["footprints"]["path"]) for r in world["regions"]}
    legacy = sorted(sid for sid, p in props.items() if "pedestrianNavigation" not in p)
    require(owners.keys() == tiles.keys() and all(p["id"] == sid and p["origin"] == tiles[sid]["origin"]
                                                 for sid, p in props.items()), "Mismatched navigation sources")
    context = {}
    for sid in legacy:
        x, y = tiles[sid]["index"]
        context[sid] = sorted(tiles.keys() & {tile_id(x+i, y+j) for i in (-1, 0, 1) for j in (-1, 0, 1)})
    barriers = network.Barriers(props, evidence).buildings
    missing = []
    for sid in legacy:
        nav = cache.load(sid, context[sid], tiles, barriers) if cache else None
        if nav is None:
            missing.append(sid)
        else:
            props[sid]["pedestrianNavigation"] = nav
    selected = sorted({key for sid in missing for key in context[sid]})
    logging.info("Recovering sidewalks for %d legacy sectors", len(missing))
    with ThreadPoolExecutor(max_workers=3) as pool:
        surfaces = dict(zip(selected, pool.map(lambda s: sidewalk(root, tiles[s]), selected)))

        def recover(sid):
            try:
                return reconstruct(tiles[sid], context[sid], surfaces, props, barriers)
            except (ValueError, geo.errors.GEOSException) as exc:
                raise ValueError(f"Cannot reconstruct {sid}: {exc}") from exc

        for sid, nav in zip(missing, pool.map(recover, missing)):
            props[sid]["pedestrianNavigation"] = nav
    if cache:
        for sid in legacy:
            cache.save(sid, props[sid]["pedestrianNavigation"])
    graph = network.build(root, world["tiles"], owners, props, evidence)
    require(not graph["missingSectors"], "Incomplete pedestrian inventory")
    logging.info("Network %s", graph["stats"])
    return props, graph, set(legacy)
