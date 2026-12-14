"""Prepare street-level data for Blender: surface classes (road/sidewalk/lot) at 0.25 m, tower slab outlines
from real LoD2.2 cross-sections, and street cameras placed on Av. Rivera and Av. Solano López.

Output: blender/scene/street.npz and blender/scene/street.json
"""
import json
import logging

import geopandas as gpd
import numpy as np
import trimesh
from rasterio import features
from rasterio.transform import from_origin
from scipy import ndimage
from shapely.geometry import Point, box
from shapely.ops import unary_union

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("street")

SCENE_DIR = "/home/claude/blender/scene"
GIS = "/home/claude/gis"
CRS = "EPSG:5382"
CELL = 0.25
TOWER_MIN_H = 25.0
FLOOR_H = 2.9
CLASS_LOT, CLASS_ROAD, CLASS_SIDEWALK = 0, 1, 2


def layer(name, sector):
    return gpd.read_file(f"{GIS}/{name}.geojson").set_crs(CRS, allow_override=True).clip(box(*sector))


def surface_classes(sector, n):
    """Road = sector minus blocks and sidewalks; sidewalks from the municipal 'aceras' layer."""
    blocks = unary_union(layer("cb_v_sig_manzanas_materializadas", sector).geometry)
    walks = unary_union(layer("cb_v_sig_aceras", sector).geometry)
    road = box(*sector).difference(unary_union([blocks, walks]))
    tr = from_origin(sector[0], sector[3], CELL, CELL)
    grid = np.full((n, n), CLASS_LOT, np.uint8)
    for geom, cls in ((road, CLASS_ROAD), (walks.difference(blocks), CLASS_SIDEWALK)):
        if not geom.is_empty:
            grid[features.geometry_mask([geom], (n, n), tr, invert=True)] = cls
    log.info("Surface classes: road %.0f%%, sidewalk %.0f%%, lots %.0f%%",
             100 * np.mean(grid == CLASS_ROAD), 100 * np.mean(grid == CLASS_SIDEWALK), 100 * np.mean(grid == CLASS_LOT))
    return grid


def tower_slabs(buildings):
    """Horizontal sections of each tall LoD2.2 building every floor -> outline rings (local coords)."""
    slabs = []
    for b in buildings:
        if b["height"] < TOWER_MIN_H:
            continue
        mesh = trimesh.Trimesh(np.array(b["v"]), np.array(b["f"]), process=True)
        z = b["ground"] + 2 * FLOOR_H
        while z < b["ground"] + b["height"] - FLOOR_H:
            sec = mesh.section(plane_origin=[0, 0, z], plane_normal=[0, 0, 1])
            if sec is not None:
                planar, _ = sec.to_2D(to_2D=np.eye(4) @ trimesh.transformations.translation_matrix([0, 0, -z]))
                for poly in planar.polygons_full:
                    if poly.area > 40:
                        ring = poly.buffer(0.45, join_style=2).exterior.coords[:-1]
                        slabs.append({"z": round(z, 2), "ring": [list(map(float, p)) for p in ring]})
            z += FLOOR_H
    log.info("Tower slabs: %d", len(slabs))
    return slabs


def street_cameras(sector, origin, dtm, grid, towers):
    """Eye-level cameras on the road surface of Rivera and Solano López, looking at the tallest tower."""
    vias = layer("cb_v_sig_vias", sector)
    corner = None
    lines = {}
    for key, pat in (("rivera", "RIVERA"), ("solano", "SOLANO")):
        lines[key] = unary_union(vias[vias["nom_calle"].str.contains(pat)].geometry)
    corner = lines["rivera"].intersection(lines["solano"])
    corner = corner if corner.geom_type == "Point" else corner.centroid
    tallest = max(towers, key=lambda t: t["height"])
    target = (tallest["cx"], tallest["cy"], tallest["ground"] + 22)
    cams = []
    for key in ("rivera", "solano"):
        line = lines[key]
        d0 = line.project(corner)
        best = None
        for d in (d0 - 75, d0 + 75, d0 - 60, d0 + 60):
            if d < 0 or d > line.length:
                continue
            p = line.interpolate(d)
            lx, ly = p.x - origin[0], p.y - origin[1]
            far = np.hypot(lx - target[0], ly - target[1])
            if best is None or far > best[2]:
                best = (lx, ly, far)
        if best is None:
            continue
        lx, ly, _ = best
        r = int((sector[3] - (ly + origin[1])) / CELL); c = int(((lx + origin[0]) - sector[0]) / CELL)
        ground = float(dtm[np.clip(r, 0, dtm.shape[0] - 1), np.clip(c, 0, dtm.shape[1] - 1)])
        on_road = bool(grid[np.clip(r, 0, grid.shape[0] - 1), np.clip(c, 0, grid.shape[1] - 1)] == CLASS_ROAD)
        cams.append({"name": f"street_{key}", "loc": [lx + 1.5, ly, ground + 1.7], "target": list(target), "on_road": on_road})
        log.info("Camera %s at %.1f,%.1f (on road: %s)", key, lx, ly, on_road)
    return cams, [corner.x - origin[0], corner.y - origin[1]]


def main():
    scene = json.load(open(f"{SCENE_DIR}/scene.json"))
    origin = np.array(scene["origin_epsg5382"])
    half = scene["size"] / 2
    sector = (origin[0] - half, origin[1] - half, origin[0] + half, origin[1] + half)
    n = int(scene["size"] / CELL)

    dtm05 = np.load(f"{SCENE_DIR}/dtm.npy")
    dtm = ndimage.zoom(dtm05, n / dtm05.shape[0], order=1)
    grid = surface_classes(sector, n)

    lod = json.load(open(f"{GIS}/buildings_lod22.json"))
    towers = []
    for b in lod["buildings"]:
        if b["height"] >= TOWER_MIN_H:
            v = np.array(b["v"])
            towers.append({"cx": float(v[:, 0].mean()), "cy": float(v[:, 1].mean()), "ground": b["ground"], "height": b["height"]})
    slabs = tower_slabs(lod["buildings"])
    cams, corner = street_cameras(sector, origin, dtm, grid, towers)

    np.savez_compressed(f"{SCENE_DIR}/street.npz", dtm=dtm.astype(np.float32), cls=grid)
    json.dump({"cell": CELL, "slabs": slabs, "cameras": cams, "corner_local": corner, "towers": towers},
              open(f"{SCENE_DIR}/street.json", "w"))
    log.info("Street data written")


if __name__ == "__main__":
    main()
