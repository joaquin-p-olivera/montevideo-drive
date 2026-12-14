"""Buceo demo area (More Buceo -> rambla/playa): data pipeline from LiDAR tiles + municipal WFS layers.

Stages: points -> rasters/ortho/DTM (with sea) -> per-parcel footprints -> (Roofer runs outside) ->
street surfaces (draped sidewalks + curb walls, road/lot classes) -> street furniture and trees.
All outputs in local meters (x east, y north, z up) relative to ORIGIN, written to data/work/ (see config.py).
"""
import json
import logging
import os
import sys

import geopandas as gpd
import laspy
import mapbox_earcut as earcut
import numpy as np
import shapely
from PIL import Image
from rasterio import features
from rasterio.transform import from_origin
from scipy import ndimage
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import unary_union

import config  # noqa: E402
import lidar_analysis as la  # noqa: E402
from parcel_footprints import fill_and_close  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("demo")

TILES = config.TILES
BBOX = config.BBOX  # EPSG:5382, More Buceo -> Playa del Buceo
CRS = config.CRS
SRC = str(config.WFS_DIR)
OUT = str(config.WORK_DIR)
CELL = 0.5
ORTHO_CELL = 0.25
CURB_H = 0.15
DRAPE_GRID = 2.0
LIDAR_TREE_MAX_H = 25.0  # taller LiDAR "trees" are towers, cranes or noise


# ---------- points and rasters ----------

def load_area_points():
    """Merge both tiles' points inside BBOX (+10 m margin) and write demo.laz for Roofer."""
    parts, header = [], None
    for path in TILES:
        las = laspy.read(path)
        m = (las.x >= BBOX[0] - 10) & (las.x < BBOX[2] + 10) & (las.y >= BBOX[1] - 10) & (las.y < BBOX[3] + 10)
        m &= ~np.isin(np.asarray(las.classification), la.NOISE_CLASSES + [105])
        parts.append(las.points[m])
        header = header or las.header
        log.info("%s: %d points in area", os.path.basename(path), int(m.sum()))
    out = laspy.LasData(header)
    out.points = laspy.ScaleAwarePointRecord(np.concatenate([p.array for p in parts]), header.point_format, header.scales, header.offsets)
    out.write(f"{OUT}/demo.laz")
    pts = {"x": np.asarray(out.x), "y": np.asarray(out.y), "z": np.asarray(out.z), "cls": np.asarray(out.classification),
           "rgb": np.stack([out.red, out.green, out.blue], axis=1)}
    log.info("Area points: %d", len(pts["x"]))
    return pts


def area_rasters(pts):
    meta = {"mins": [BBOX[0], BBOX[1], 0], "maxs": [BBOX[2], BBOX[3], 0]}
    m = (pts["x"] >= BBOX[0]) & (pts["x"] < BBOX[2]) & (pts["y"] >= BBOX[1]) & (pts["y"] < BBOX[3])
    pts = dict(pts, ret=np.ones(len(pts["x"])), nret=np.ones(len(pts["x"])), intensity=np.zeros(len(pts["x"])))
    return la.rasterize(pts, meta, mask=m, bounds=BBOX)


def ortho(pts):
    """Top-down RGB (highest point per 0.25 m cell), gaps filled by nearest."""
    x0, y0, x1, y1 = BBOX
    nx, ny = int((x1 - x0) / ORTHO_CELL), int((y1 - y0) / ORTHO_CELL)
    m = (pts["x"] >= x0) & (pts["x"] < x1) & (pts["y"] >= y0) & (pts["y"] < y1)
    x, y, z, rgb = pts["x"][m], pts["y"][m], pts["z"][m], pts["rgb"][m]
    idx = ((y1 - y) / ORTHO_CELL).astype(int).clip(0, ny - 1) * nx + ((x - x0) / ORTHO_CELL).astype(int).clip(0, nx - 1)
    order = np.argsort(z)
    img = np.zeros((nx * ny, 3), np.uint8)
    filled = np.zeros(nx * ny, bool)
    img[idx[order]] = (rgb[order] >> 8).astype(np.uint8)
    filled[idx] = True
    img = img.reshape(ny, nx, 3)
    near = ndimage.distance_transform_edt(~filled.reshape(ny, nx), return_distances=False, return_indices=True)
    Image.fromarray(img[tuple(near)]).save(f"{OUT}/ortho.png")
    log.info("Ortho %dx%d (%.1f%% cells with points)", nx, ny, 100 * filled.mean())


def terrain_and_sea(pts, rasters):
    """Smoothed DTM; sea cells (water class or no ground near the coast) pushed below the water plane."""
    water = np.zeros(rasters["shape"], np.int32)
    x0, _, _, y1 = rasters["bounds"]
    ny, nx = rasters["shape"]
    w = np.isin(pts["cls"], [9, 24]) & (np.abs(pts["z"] - np.median(pts["z"][pts["cls"] == 9])) < 0.3)  # hydro-flattened water
    col = ((pts["x"][w] - x0) / CELL).astype(int); row = ((y1 - pts["y"][w]) / CELL).astype(int)
    ok = (col >= 0) & (col < nx) & (row >= 0) & (row < ny)
    np.add.at(water, (row[ok], col[ok]), 1)
    sea_z = float(np.median(pts["z"][w])) if w.any() else 0.0
    no_ground = ~np.isfinite(rasters["dtm"])
    sea = ndimage.binary_closing((water > 0) & no_ground, iterations=2, border_value=1)
    lab, _ = ndimage.label(sea)
    edge_labels = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    sea = np.isin(lab, list(edge_labels)) & (lab > 0)  # only sea connected to the area border
    dtm = ndimage.gaussian_filter(rasters["dtm_filled"], sigma=3)
    dtm = np.where(sea, sea_z - 1.5, dtm)
    log.info("Sea level %.2f m, sea cells %.1f%%", sea_z, 100 * sea.mean())
    return dtm, sea, sea_z


# ---------- municipal layers ----------

def layer(name):
    path = f"{SRC}/{name}.geojson"
    gdf = gpd.read_file(path).set_crs(CRS, allow_override=True)
    return gdf.clip(box(*BBOX)) if len(gdf) else gdf


def footprints(rasters):
    """LiDAR class-6 mask split by parcels -> per-parcel footprints with heights (for Roofer)."""
    mask = ndimage.binary_opening(ndimage.binary_closing(rasters["building_hits"] > 0, iterations=1), iterations=1)
    tr = from_origin(BBOX[0], BBOX[3], CELL, CELL)
    polys = [Polygon(g["coordinates"][0], g["coordinates"][1:]) for g, v in features.shapes(mask.astype(np.uint8), mask=mask, transform=tr) if v == 1]
    lidar = gpd.GeoDataFrame(geometry=polys, crs=CRS)
    parcels = layer("cb_v_mdg_parcelas_citim")
    pieces = gpd.overlay(lidar, parcels[["padron", "ph", "geometry"]], how="intersection").explode(index_parts=False)
    pieces = pieces[pieces.area >= 10].copy()
    pieces["geometry"] = pieces.geometry.apply(fill_and_close)
    pieces = pieces[pieces.geometry.is_valid & ~pieces.geometry.is_empty].explode(index_parts=False)
    pieces = pieces[pieces.area >= 10].reset_index(drop=True)
    ndsm = ndimage.median_filter(rasters["ndsm"], size=3)
    hmed = [float(np.median(ndsm[features.geometry_mask([g], ndsm.shape, tr, invert=True)])) for g in pieces.geometry]
    pieces["h_median"] = np.round(hmed, 2)
    pieces = pieces[pieces["h_median"] > 2.0].reset_index(drop=True)
    pieces["fid_b"] = np.arange(len(pieces))
    pieces.to_file(f"{OUT}/footprints.gpkg", layer="footprints", driver="GPKG")
    log.info("Footprints: %d from %d LiDAR blobs and %d parcels", len(pieces), len(lidar), len(parcels))


# ---------- draped vector surfaces ----------

def sample(dtm, x, y):
    """Bilinear DTM sample at EPSG:5382 coordinates."""
    c = (np.asarray(x) - BBOX[0]) / CELL - 0.5
    r = (BBOX[3] - np.asarray(y)) / CELL - 0.5
    return ndimage.map_coordinates(dtm, [r, c], order=1, mode="nearest")


def drape_polygon(geom, dtm, z_off, origin):
    """Triangulate a polygon split on a DRAPE_GRID lattice so it follows the terrain; returns verts, tris."""
    verts, tris = [], []
    minx, miny, maxx, maxy = geom.bounds
    for gx in np.arange(np.floor(minx / DRAPE_GRID) * DRAPE_GRID, maxx, DRAPE_GRID * 8):
        for gy in np.arange(np.floor(miny / DRAPE_GRID) * DRAPE_GRID, maxy, DRAPE_GRID * 8):
            chunk = geom.intersection(box(gx, gy, gx + DRAPE_GRID * 8, gy + DRAPE_GRID * 8))
            if chunk.is_empty:
                continue
            for part in shapely.get_parts(chunk):
                if part.geom_type != "Polygon" or part.area < 0.01:
                    continue
                seg = [g for g in shapely.get_parts(part.segmentize(DRAPE_GRID)) if g.geom_type == "Polygon"]
                if not seg:
                    continue
                part = seg[0]
                rings = [np.array(part.exterior.coords)[:-1]] + [np.array(h.coords)[:-1] for h in part.interiors]
                p2 = np.vstack(rings)
                ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
                t = earcut.triangulate_float64(p2, ends).reshape(-1, 3)
                if not len(t):
                    continue
                z = sample(dtm, p2[:, 0], p2[:, 1]) + z_off
                k = sum(len(v) for v in verts)
                verts.append(np.column_stack([p2[:, 0] - origin[0], p2[:, 1] - origin[1], z - origin[2]]))
                tris.append(t + k)
    if not verts:
        return np.zeros((0, 3)), np.zeros((0, 3), int)
    return np.vstack(verts), np.vstack(tris)


def curb_walls(geom, dtm, height, origin):
    """Vertical curb faces along every sidewalk boundary (from ground to ground+height)."""
    verts, quads = [], []
    for part in shapely.get_parts(geom):
        if part.geom_type != "Polygon":
            continue
        for ring in [part.exterior, *part.interiors]:
            line = LineString(ring.coords).segmentize(DRAPE_GRID)
            c = np.array(line.coords)
            z = sample(dtm, c[:, 0], c[:, 1])
            for i in range(len(c) - 1):
                k = len(verts)
                for (x, y), zz, dz in (((c[i]), z[i], 0), ((c[i + 1]), z[i + 1], 0), ((c[i + 1]), z[i + 1], height), ((c[i]), z[i], height)):
                    verts.append((x - origin[0], y - origin[1], zz + dz - origin[2]))
                quads.append((k, k + 1, k + 2, k + 3))
    v, q = np.array(verts), np.array(quads)
    tris = np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]) if len(q) else np.zeros((0, 3), int)
    return v, tris


def street_surfaces(dtm, sea, origin):
    """Sidewalk slabs + curbs (vector), and a per-cell class grid for the heightfield (0 lot, 1 road, 3 sea)."""
    blocks = unary_union(layer("cb_v_sig_manzanas_materializadas").geometry)
    walks = unary_union(list(layer("cb_v_sig_aceras").geometry) + list(layer("cb_AceraRambla").geometry))
    walks = walks.difference(blocks).buffer(0)
    vias = layer("cb_v_sig_vias")
    corridor = unary_union(vias.geometry.buffer(9))
    # parks and green public spaces are not roadway, except a minimal lane around centerlines that cross them
    green = unary_union(layer("cb_v_sig_espacios_publicos").geometry)
    lanes = unary_union(vias.geometry.buffer(3.5))
    road = corridor.difference(unary_union([blocks, walks, green]))
    road = unary_union([road, lanes.difference(unary_union([blocks, walks]))]).intersection(box(*BBOX))
    sea_poly = unary_union([Polygon(g["coordinates"][0]) for g, v in features.shapes(sea.astype(np.uint8), mask=sea, transform=from_origin(BBOX[0], BBOX[3], CELL, CELL))])
    road = road.difference(sea_poly.buffer(1))
    walks = walks.difference(sea_poly.buffer(1))

    sv, st = drape_polygon(walks, dtm, CURB_H, origin)
    cv, ct = curb_walls(walks, dtm, CURB_H, origin)
    rv, rt = drape_polygon(road, dtm, 0.02, origin)
    paved = features.geometry_mask([unary_union([road, walks]).buffer(0.6)], dtm.shape, from_origin(BBOX[0], BBOX[3], CELL, CELL), invert=True)
    np.save(f"{OUT}/paved.npy", paved)
    np.savez_compressed(f"{OUT}/street_meshes.npz", sidewalk_v=sv, sidewalk_t=st, curb_v=cv, curb_t=ct, road_v=rv, road_t=rt)
    gpd.GeoDataFrame(geometry=[road], crs=CRS).to_file(f"{OUT}/road.geojson", driver="GeoJSON")  # for street_details.py
    log.info("Sidewalks %.0f m² (%d tris), curbs %d tris, road %.0f m² (%d tris)", walks.area, len(st), len(ct), road.area, len(rt))
    return road, walks


# ---------- street furniture and trees ----------

def nearest_road_heading(pt, road_lines):
    """Heading (radians) from a point toward the closest street centerline (for lamp arms, shelters)."""
    d = road_lines.project(pt)
    q = road_lines.interpolate(d)
    return float(np.arctan2(q.y - pt.y, q.x - pt.x))


def instances(dtm, rasters, origin, pts):
    """Real positions: municipal trees (species, height), lamps, containers, bus stops; plus LiDAR-only trees."""
    road_lines = unary_union(layer("cb_v_sig_vias").geometry)
    out = []
    trees = layer("ssmm_v_sig_arboles")
    for _, r in trees.iterrows():
        p = r.geometry
        out.append({"type": "tree", "kind": r.get("nom_comun") or "Arbol", "x": p.x, "y": p.y,
                    "height": float(r.get("altura") or 8), "source": "municipal"})
    lidar_trees = lidar_tree_tops(pts, rasters)
    muni = np.array([[t["x"], t["y"]] for t in out]) if out else np.zeros((0, 2))
    # building footprints: LiDAR "trees" inside them are roof clutter, and >25 m tops are towers/cranes
    fp_path = f"{OUT}/footprints.gpkg"
    buildings = unary_union(gpd.read_file(fp_path).geometry) if os.path.exists(fp_path) else None
    added = 0
    for t in lidar_trees:
        if len(muni) and np.min(np.hypot(muni[:, 0] - t[0], muni[:, 1] - t[1])) < 4.0:
            continue
        if t[2] > LIDAR_TREE_MAX_H or (buildings is not None and buildings.contains(Point(t[0], t[1]))):
            continue
        out.append({"type": "tree", "kind": "LiDAR", "x": t[0], "y": t[1], "height": t[2], "radius": t[3], "source": "lidar"})
        added += 1
    for name, kind in (("ssmm_v_utap_luminaria", "lamp"), ("ssmm_contenedores_domiciliarios", "container"),
                       ("vyt_v_uptu_ubic_paradas_con_horarios", "bus_stop")):
        g = layer(name)
        for _, r in g.iterrows():
            p = r.geometry
            item = {"type": kind, "kind": kind, "x": p.x, "y": p.y, "heading": nearest_road_heading(p, road_lines)}
            if kind == "bus_stop":
                item["shelter"] = str(r.get("refugio", "")).strip() == "Bueno"
            out.append(item)
    for it in out:
        it["z"] = float(sample(dtm, [it["x"]], [it["y"]])[0])
        it["x"], it["y"], it["z"] = round(it["x"] - origin[0], 2), round(it["y"] - origin[1], 2), round(it["z"] - origin[2], 2)
    json.dump(out, open(f"{OUT}/instances.json", "w"))
    kinds = {}
    for it in out:
        kinds[f"{it['type']}:{it.get('source', '')}"] = kinds.get(f"{it['type']}:{it.get('source', '')}", 0) + 1
    log.info("Instances: %s (LiDAR-only trees added: %d)", kinds, added)


def lidar_tree_tops(pts, rasters):
    """Local maxima of high-vegetation height -> (x, y, height, crown radius)."""
    x0, y0, x1, y1 = BBOX
    cell = 1.0
    nx, ny = int((x1 - x0) / cell), int((y1 - y0) / cell)
    m = (pts["x"] >= x0) & (pts["x"] < x1) & (pts["y"] >= y0) & (pts["y"] < y1) & np.isin(pts["cls"], [4, 5])
    idx = ((y1 - pts["y"][m]) / cell).astype(int).clip(0, ny - 1) * nx + ((pts["x"][m] - x0) / cell).astype(int).clip(0, nx - 1)
    top = np.full(nx * ny, -np.inf)
    np.maximum.at(top, idx, pts["z"][m])
    top = top.reshape(ny, nx)
    dtm = ndimage.zoom(rasters["dtm_filled"], (ny / rasters["shape"][0], nx / rasters["shape"][1]), order=1)
    h = np.where(np.isfinite(top), top - dtm, 0)
    canopy = h > 3.0
    peaks = (h == ndimage.maximum_filter(h, size=5)) & canopy & (h > 4.0)
    dist = ndimage.distance_transform_edt(canopy)
    return [(x0 + (c + 0.5) * cell, y1 - (r + 0.5) * cell, float(h[r, c]), float(np.clip(dist[r, c] * 1.1, 1.2, 6.0)))
            for r, c in zip(*np.nonzero(peaks))]


def main():
    os.makedirs(OUT, exist_ok=True)
    stage = sys.argv[1] if len(sys.argv) > 1 else "all"
    pts = load_area_points()
    rasters = area_rasters(pts)
    dtm, sea, sea_z = terrain_and_sea(pts, rasters)
    origin = ((BBOX[0] + BBOX[2]) / 2, (BBOX[1] + BBOX[3]) / 2, float(round(sea_z, 2)))
    if stage in ("all", "footprints"):
        ortho(pts)
        footprints(rasters)
    if stage in ("all", "street"):
        np.save(f"{OUT}/dtm.npy", (dtm - origin[2]).astype(np.float32))
        np.save(f"{OUT}/sea.npy", sea)
        street_surfaces(dtm, sea, origin)
        instances(dtm, rasters, origin, pts)
        json.dump({"bbox_epsg5382": BBOX, "origin_epsg5382": origin, "cell": CELL, "sea_level_local": 0.0,
                   "size": [BBOX[2] - BBOX[0], BBOX[3] - BBOX[1]]}, open(f"{OUT}/scene.json", "w"))
    log.info("Stage '%s' done", stage)


if __name__ == "__main__":
    main()
