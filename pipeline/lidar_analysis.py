"""Analyze a Montevideo LiDAR tile (LAZ) and produce rasters, plots and a first 3D mesh.

Usage: python3 lidar_analysis.py <file.laz> [output_dir]
"""
import json
import logging
import os
import sys

import laspy
import matplotlib
import numpy as np
import trimesh
from pyproj import CRS, Transformer
from scipy import ndimage

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("lidar")

ASPRS_CLASSES = {
    0: "Never classified", 1: "Unclassified", 2: "Ground", 3: "Low vegetation",
    4: "Medium vegetation", 5: "High vegetation", 6: "Building", 7: "Low noise",
    9: "Water", 10: "Rail", 11: "Road surface", 13: "Wire guard", 14: "Wire conductor",
    15: "Transmission tower", 17: "Bridge deck", 18: "High noise",
}
NOISE_CLASSES = [7, 18, 120]  # 120 = custom noise class observed in IM 2024 tiles
CELL_SIZE = 0.5          # raster resolution in meters
SECTOR_SIZE = 200.0      # side of the demo sector in meters
MIN_BUILDING_AREA = 20.0  # m², smaller blobs are discarded


def read_header(path):
    """Return header metadata and the CRS found in the VLRs."""
    with laspy.open(path) as reader:
        hdr = reader.header
        crs = hdr.parse_crs()
        meta = {
            "file_size_mb": round(os.path.getsize(path) / 1e6, 1),
            "las_version": str(hdr.version),
            "point_format": hdr.point_format.id,
            "point_count": int(hdr.point_count),
            "dimensions": list(hdr.point_format.dimension_names),
            "mins": [round(v, 2) for v in hdr.mins],
            "maxs": [round(v, 2) for v in hdr.maxs],
            "scales": list(hdr.scales),
            "crs": crs.name if crs else None,
            "epsg": crs.to_epsg() if crs else None,
            "vlrs": [v.description for v in hdr.vlrs] + [v.description for v in hdr.evlrs or []],
        }
    meta["extent_m"] = [round(meta["maxs"][i] - meta["mins"][i], 1) for i in range(3)]
    log.info("Header: %s", json.dumps({k: v for k, v in meta.items() if k != "dimensions"}))
    return meta, crs


def locate(meta, crs):
    """Convert the tile center and corners to WGS84."""
    src = crs if crs else CRS.from_epsg(5382)
    to_wgs = Transformer.from_crs(src, 4326, always_xy=True)
    cx = (meta["mins"][0] + meta["maxs"][0]) / 2
    cy = (meta["mins"][1] + meta["maxs"][1]) / 2
    lon, lat = to_wgs.transform(cx, cy)
    sw = to_wgs.transform(meta["mins"][0], meta["mins"][1])
    ne = to_wgs.transform(meta["maxs"][0], meta["maxs"][1])
    loc = {"center_latlon": [round(lat, 6), round(lon, 6)],
           "sw_latlon": [round(sw[1], 6), round(sw[0], 6)],
           "ne_latlon": [round(ne[1], 6), round(ne[0], 6)],
           "google_maps": f"https://www.google.com/maps/@{lat:.6f},{lon:.6f},16z"}
    log.info("Location: %s", loc)
    return loc


def load_points(path):
    """Read all points into a dict of numpy arrays."""
    las = laspy.read(path)
    pts = {"x": np.asarray(las.x), "y": np.asarray(las.y), "z": np.asarray(las.z),
           "cls": np.asarray(las.classification), "ret": np.asarray(las.return_number),
           "nret": np.asarray(las.number_of_returns), "intensity": np.asarray(las.intensity)}
    names = set(las.point_format.dimension_names)
    if {"red", "green", "blue"} <= names:
        pts["rgb"] = np.stack([las.red, las.green, las.blue], axis=1)
    log.info("Loaded %d points", len(pts["x"]))
    return pts


def summarize(pts, meta):
    """Classification counts, RGB check, return stats, density."""
    values, counts = np.unique(pts["cls"], return_counts=True)
    total = len(pts["cls"])
    classes = {f"{int(v)} {ASPRS_CLASSES.get(int(v), 'Other/custom')}":
               {"points": int(c), "pct": round(100 * c / total, 2)} for v, c in zip(values, counts)}
    summary = {"classes": classes}
    if "rgb" in pts:
        rgb = pts["rgb"]
        nonzero = float(np.mean(rgb.sum(axis=1) > 0))
        summary["rgb"] = {"present": True, "max_value": int(rgb.max()),
                          "nonzero_fraction": round(nonzero, 4),
                          "bit_depth_guess": 16 if rgb.max() > 255 else 8}
    else:
        summary["rgb"] = {"present": False}
    area = meta["extent_m"][0] * meta["extent_m"][1]
    summary["density_pts_m2"] = round(total / area, 1)
    summary["ground_density_pts_m2"] = round(int(np.sum(pts["cls"] == 2)) / area, 1)
    summary["max_returns"] = int(pts["nret"].max())
    summary["z_percentiles"] = [round(float(v), 1) for v in np.percentile(pts["z"], [0, 1, 50, 99, 100])]
    log.info("Summary: %s", json.dumps(summary))
    return summary


def grid_index(x, y, x0, y0, nx, ny):
    """Map coordinates to flat raster indices (row 0 = north)."""
    col = np.clip(((x - x0) / CELL_SIZE).astype(np.int64), 0, nx - 1)
    row = np.clip(((y0 + ny * CELL_SIZE - y) / CELL_SIZE).astype(np.int64), 0, ny - 1)
    return row * nx + col


def rasterize(pts, meta, mask=None, bounds=None):
    """Build DTM (min ground), DSM (max all), class mode proxy and RGB rasters."""
    x0, y0, x1, y1 = bounds or (meta["mins"][0], meta["mins"][1], meta["maxs"][0], meta["maxs"][1])
    nx, ny = int(np.ceil((x1 - x0) / CELL_SIZE)), int(np.ceil((y1 - y0) / CELL_SIZE))
    sel = np.ones(len(pts["x"]), bool) if mask is None else mask
    sel &= ~np.isin(pts["cls"], NOISE_CLASSES)  # drop noise
    x, y, z, c = pts["x"][sel], pts["y"][sel], pts["z"][sel], pts["cls"][sel]
    idx = grid_index(x, y, x0, y0, nx, ny)

    dsm = np.full(nx * ny, -np.inf)
    np.maximum.at(dsm, idx, z)
    g = c == 2
    dtm = np.full(nx * ny, np.inf)
    np.minimum.at(dtm, idx[g], z[g])
    bld = np.zeros(nx * ny, np.int32)
    np.add.at(bld, idx[c == 6], 1)
    unc = np.zeros(nx * ny, np.int32)
    np.add.at(unc, idx[c == 1], 1)
    veg = np.zeros(nx * ny, np.int32)
    np.add.at(veg, idx[np.isin(c, [3, 4, 5])], 1)

    rasters = {"dsm": dsm.reshape(ny, nx), "dtm": dtm.reshape(ny, nx),
               "building_hits": bld.reshape(ny, nx), "veg_hits": veg.reshape(ny, nx), "unc_hits": unc.reshape(ny, nx),
               "bounds": (x0, y0, x0 + nx * CELL_SIZE, y0 + ny * CELL_SIZE), "shape": (ny, nx)}
    if "rgb" in pts:
        rgb = pts["rgb"][sel].astype(np.float64)
        top = np.full(nx * ny, -np.inf)
        np.maximum.at(top, idx, z)
        is_top = z >= top[idx] - 1e-6  # color of highest point per cell
        img = np.zeros((nx * ny, 3))
        img[idx[is_top]] = rgb[is_top]
        scale = 65535.0 if pts["rgb"].max() > 255 else 255.0
        rasters["rgb"] = np.clip(img.reshape(ny, nx, 3) / scale, 0, 1)
    rasters["dsm"][~np.isfinite(rasters["dsm"])] = np.nan
    rasters["dtm"][~np.isfinite(rasters["dtm"])] = np.nan
    rasters["dtm_filled"] = fill_nan(rasters["dtm"])
    rasters["dsm_filled"] = fill_nan(rasters["dsm"])
    rasters["ndsm"] = rasters["dsm_filled"] - rasters["dtm_filled"]
    log.info("Rasterized %dx%d cells at %.1fm", nx, ny, CELL_SIZE)
    return rasters


def fill_nan(arr):
    """Fill NaN cells with the nearest valid value."""
    if not np.isnan(arr).any():
        return arr.copy()
    if np.isnan(arr).all():
        return np.zeros_like(arr)
    idx = ndimage.distance_transform_edt(np.isnan(arr), return_distances=False, return_indices=True)
    return arr[tuple(idx)]


def detect_buildings(rasters):
    """Connected components of building-classified cells, with real heights from nDSM."""
    mask = ndimage.binary_closing(rasters["building_hits"] > 0, iterations=2)
    mask = ndimage.binary_opening(mask, iterations=1)
    labels, n = ndimage.label(mask)
    cell_area = CELL_SIZE ** 2
    buildings = []
    for i, sl in enumerate(ndimage.find_objects(labels), start=1):
        region = labels[sl] == i
        area = region.sum() * cell_area
        if area < MIN_BUILDING_AREA:
            labels[sl][region] = 0
            continue
        h = rasters["ndsm"][sl][region]
        buildings.append({"id": i, "area_m2": round(float(area), 1),
                          "height_median_m": round(float(np.median(h)), 1),
                          "height_max_m": round(float(np.percentile(h, 98)), 1)})
    log.info("Detected %d building footprints (>= %.0f m²)", len(buildings), MIN_BUILDING_AREA)
    return labels, buildings


def pick_sector(rasters):
    """Choose the SECTOR_SIZE square with most building cells (fallback: most nDSM relief)."""
    k = int(SECTOR_SIZE / CELL_SIZE)
    score_src = (rasters["building_hits"] > 0).astype(float)
    if score_src.sum() == 0:
        score_src = (rasters["ndsm"] > 2.5).astype(float)
    ny, nx = score_src.shape
    if ny <= k or nx <= k:
        return rasters["bounds"]
    integral = score_src.cumsum(0).cumsum(1)
    s = integral[k:, k:] - integral[:-k, k:] - integral[k:, :-k] + integral[:-k, :-k]
    r, c = np.unravel_index(np.argmax(s), s.shape)
    x0, _, _, y1 = rasters["bounds"]
    sx0, sy1 = x0 + (c + 1) * CELL_SIZE, y1 - (r + 1) * CELL_SIZE
    sector = (sx0, sy1 - SECTOR_SIZE, sx0 + SECTOR_SIZE, sy1)
    log.info("Sector picked: %s (building cells=%d)", [round(v, 1) for v in sector], int(s[r, c]))
    return sector


def save_overview(rasters, labels, out, title, sector=None):
    """Aerial overview panels: RGB, DSM hillshade, nDSM, classes."""
    x0, y0, x1, y1 = rasters["bounds"]
    ext = (x0, x1, y0, y1)
    panels = [("RGB (color del punto más alto)", rasters.get("rgb")), ("DSM sombreado", None),
              ("Altura sobre terreno (nDSM, m)", rasters["ndsm"]), ("Edificio (rojo) / vegetación (verde) / sin clasificar >2,5 m (naranja)", None)]
    fig, axes = plt.subplots(2, 2, figsize=(14, 13))
    for ax, (name, data) in zip(axes.ravel(), panels):
        ax.set_title(name)
        if name.startswith("RGB"):
            ax.imshow(data if data is not None else np.zeros((2, 2)), extent=ext)
        elif name.startswith("DSM"):
            gy, gx = np.gradient(rasters["dsm_filled"], CELL_SIZE)
            shade = np.clip(0.6 - 0.5 * (gx - gy) / np.sqrt(1 + gx ** 2 + gy ** 2), 0, 1)
            ax.imshow(shade, cmap="gray", extent=ext)
        elif name.startswith("Altura"):
            im = ax.imshow(np.clip(data, 0, 40), cmap="viridis", extent=ext)
            fig.colorbar(im, ax=ax, fraction=0.04)
        else:
            img = np.ones(labels.shape + (3,)) * 0.92
            img[rasters["veg_hits"] > 0] = (0.3, 0.7, 0.3)
            elevated_unc = (rasters["unc_hits"] > 0) & (rasters["ndsm"] > 2.5) & (rasters["veg_hits"] == 0) & (labels == 0)
            img[elevated_unc] = (1.0, 0.6, 0.0)
            img[labels > 0] = (0.85, 0.15, 0.15)
            ax.imshow(img, extent=ext)
        if sector:
            sx0, sy0, sx1, sy1 = sector
            ax.plot([sx0, sx1, sx1, sx0, sx0], [sy0, sy0, sy1, sy1, sy0], "y-", lw=2)
        ax.ticklabel_format(useOffset=False, style="plain")
        ax.tick_params(labelsize=7)
    fig.suptitle(title)
    fig.tight_layout()
    fig.savefig(out, dpi=110)
    plt.close(fig)
    log.info("Saved %s", out)


def save_3d_points(pts, sector, out):
    """Oblique 3D scatter of real points in the sector, colored by RGB or class."""
    sx0, sy0, sx1, sy1 = sector
    m = (pts["x"] >= sx0) & (pts["x"] < sx1) & (pts["y"] >= sy0) & (pts["y"] < sy1) & ~np.isin(pts["cls"], NOISE_CLASSES)
    idx = np.flatnonzero(m)
    idx = np.random.default_rng(0).choice(idx, min(len(idx), 250_000), replace=False)
    if "rgb" in pts and pts["rgb"][idx].max() > 0:
        col = pts["rgb"][idx] / (65535.0 if pts["rgb"].max() > 255 else 255.0)
    else:
        cmap = {2: (0.6, 0.5, 0.35), 6: (0.85, 0.15, 0.15), 3: (0.4, 0.8, 0.3), 4: (0.3, 0.7, 0.25), 5: (0.1, 0.5, 0.1)}
        col = np.array([cmap.get(int(c), (0.5, 0.5, 0.5)) for c in pts["cls"][idx]])
    fig = plt.figure(figsize=(13, 9))
    ax = fig.add_subplot(projection="3d")
    ax.scatter(pts["x"][idx] - sx0, pts["y"][idx] - sy0, pts["z"][idx], c=col, s=0.15, linewidths=0)
    ax.set_box_aspect((1, 1, 0.25))
    ax.view_init(elev=35, azim=-60)
    ax.set_xlabel("x (m)")
    ax.set_ylabel("y (m)")
    ax.set_zlabel("z (m)")
    ax.set_title(f"Nube de puntos real del sector ({len(idx):,} pts muestreados)")
    fig.tight_layout()
    fig.savefig(out, dpi=120)
    plt.close(fig)
    log.info("Saved %s", out)
    return int(m.sum())


def heightfield_mesh(height, rgb, bounds, origin):
    """Triangulate a raster heightfield into a vertex-colored mesh (local coords, Z up)."""
    ny, nx = height.shape
    x0, _, _, y1 = bounds
    xs = x0 + (np.arange(nx) + 0.5) * CELL_SIZE - origin[0]
    ys = y1 - (np.arange(ny) + 0.5) * CELL_SIZE - origin[1]
    gx, gy = np.meshgrid(xs, ys)
    verts = np.column_stack([gx.ravel(), gy.ravel(), (height - origin[2]).ravel()])
    ii = np.arange(ny * nx).reshape(ny, nx)
    a, b, c, d = ii[:-1, :-1].ravel(), ii[:-1, 1:].ravel(), ii[1:, :-1].ravel(), ii[1:, 1:].ravel()
    faces = np.concatenate([np.column_stack([a, c, b]), np.column_stack([b, c, d])])
    colors = None
    if rgb is not None:
        colors = (np.clip(rgb.reshape(-1, 3), 0, 1) * 255).astype(np.uint8)
        colors = np.column_stack([colors, np.full(len(colors), 255, np.uint8)])
    return trimesh.Trimesh(vertices=verts, faces=faces, vertex_colors=colors, process=False)


def building_prisms(labels, rasters, origin):
    """Extrude each real footprint to its median LiDAR roof height (LoD1)."""
    import trimesh.creation as tc
    from shapely.geometry import shape
    from rasterio import features
    from rasterio.transform import from_origin
    x0, _, _, y1 = rasters["bounds"]
    transform = from_origin(x0 - origin[0], y1 - origin[1], CELL_SIZE, CELL_SIZE)
    meshes = []
    for geom, val in features.shapes(labels.astype(np.int32), mask=labels > 0, transform=transform):
        poly = shape(geom).simplify(0.5)
        if poly.area < MIN_BUILDING_AREA or not poly.is_valid:
            continue
        region = labels == int(val)
        base = float(np.median(rasters["dtm_filled"][region])) - origin[2]
        top = float(np.median(rasters["dsm_filled"][region])) - origin[2]
        if top - base < 2.0:
            continue
        prism = tc.extrude_polygon(poly, height=top - base)
        prism.apply_translation([0, 0, base])
        prism.visual.face_colors = [200, 190, 175, 255]
        meshes.append(prism)
    log.info("Built %d LoD1 building prisms", len(meshes))
    return trimesh.util.concatenate(meshes) if meshes else None


def export_meshes(sector_rasters, labels, out_dir):
    """Export DSM surface, DTM terrain and LoD1 buildings as GLB/OBJ (Y-up for glTF)."""
    x0, y0, x1, y1 = sector_rasters["bounds"]
    origin = ((x0 + x1) / 2, (y0 + y1) / 2, float(np.nanmin(sector_rasters["dtm_filled"])))
    rgb = sector_rasters.get("rgb")
    z_up_to_y_up = trimesh.transformations.rotation_matrix(-np.pi / 2, [1, 0, 0])
    outputs = {}
    surfaces = {"dsm_surface": sector_rasters["dsm_filled"], "terrain_dtm": sector_rasters["dtm_filled"]}
    for name, h in surfaces.items():
        mesh = heightfield_mesh(h, rgb, sector_rasters["bounds"], origin)
        mesh.apply_transform(z_up_to_y_up)
        path = os.path.join(out_dir, f"{name}.glb")
        mesh.export(path)
        outputs[name] = {"path": path, "faces": len(mesh.faces), "mb": round(os.path.getsize(path) / 1e6, 1)}
    bmesh = building_prisms(labels, sector_rasters, origin)
    if bmesh is not None:
        bmesh.apply_transform(z_up_to_y_up)
        for ext in ("glb", "obj"):
            path = os.path.join(out_dir, f"buildings_lod1.{ext}")
            bmesh.export(path)
        outputs["buildings_lod1"] = {"path": os.path.join(out_dir, "buildings_lod1.glb"), "faces": len(bmesh.faces)}
    outputs["origin_epsg5382"] = [round(v, 2) for v in origin]
    log.info("Exported meshes: %s", json.dumps(outputs))
    return outputs


def save_sector_points(pts, sector, out):
    """Write the sector's real points as a smaller LAZ for later tools (PDAL, Roofer, CloudCompare)."""
    sx0, sy0, sx1, sy1 = sector
    m = (pts["x"] >= sx0) & (pts["x"] < sx1) & (pts["y"] >= sy0) & (pts["y"] < sy1)
    np.save(out.replace(".laz", "_mask.npy"), np.flatnonzero(m))
    return int(m.sum())


def main():
    if len(sys.argv) < 2:
        sys.exit("usage: lidar_analysis.py <file.laz> [output_dir]")
    path = sys.argv[1]
    out_dir = sys.argv[2] if len(sys.argv) > 2 else "out_" + os.path.splitext(os.path.basename(path))[0]
    os.makedirs(out_dir, exist_ok=True)

    meta, crs = read_header(path)
    loc = locate(meta, crs)
    pts = load_points(path)
    summary = summarize(pts, meta)

    full = rasterize(pts, meta)
    labels, buildings = detect_buildings(full)
    sector = pick_sector(full)
    save_overview(full, labels, os.path.join(out_dir, "overview_tile.png"), os.path.basename(path), sector)

    sector_mask = (pts["x"] >= sector[0]) & (pts["x"] < sector[2]) & (pts["y"] >= sector[1]) & (pts["y"] < sector[3])
    sec = rasterize(pts, meta, mask=sector_mask.copy(), bounds=sector)
    sec_labels, sec_buildings = detect_buildings(sec)
    save_overview(sec, sec_labels, os.path.join(out_dir, "overview_sector.png"), "Sector 200x200 m", None)
    n_sector = save_3d_points(pts, sector, os.path.join(out_dir, "points_3d_sector.png"))
    meshes = export_meshes(sec, sec_labels, out_dir)

    report = {"metadata": meta, "location": loc, "summary": summary,
              "buildings_tile": {"count": len(buildings),
                                 "tallest": sorted(buildings, key=lambda b: -b["height_max_m"])[:5]},
              "sector": {"bounds_epsg5382": [round(v, 1) for v in sector], "points": n_sector,
                         "buildings": sec_buildings}, "meshes": meshes}
    with open(os.path.join(out_dir, "report.json"), "w") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)
    log.info("Done. Report at %s", os.path.join(out_dir, "report.json"))


if __name__ == "__main__":
    main()


STEP_HEIGHT = 3.0  # meters per quantized roof level (~one storey)


def stepped_prisms(rasters, origin, min_area=8.0):
    """LoD1.5: split building cells into height plateaus and extrude each to its own measured height.

    Unlike building_prisms (one median height per connected footprint), this keeps towers on podiums
    and differently-tall neighbours as separate blocks. Every height comes from the LiDAR nDSM.
    """
    import trimesh.creation as tc
    from rasterio import features
    from rasterio.transform import from_origin
    from shapely.geometry import shape

    mask = ndimage.binary_opening(ndimage.binary_closing(rasters["building_hits"] > 0, iterations=1), iterations=1)
    ndsm = ndimage.median_filter(rasters["ndsm"], size=3)
    level = np.where(mask & (ndsm > 2.0), np.round(ndsm / STEP_HEIGHT).astype(np.int32), 0)
    x0, _, _, y1 = rasters["bounds"]
    transform = from_origin(x0 - origin[0], y1 - origin[1], CELL_SIZE, CELL_SIZE)
    meshes, n_regions = [], 0
    for lv in np.unique(level[level > 0]):
        lab, _ = ndimage.label(level == lv)
        for geom, val in features.shapes(lab.astype(np.int32), mask=lab > 0, transform=transform):
            poly = shape(geom).simplify(0.35)
            if poly.is_empty or poly.area < min_area or not poly.is_valid:
                continue
            region = lab == int(val)
            base = float(np.percentile(rasters["dtm_filled"][region], 10)) - origin[2]
            top = float(np.median(rasters["dtm_filled"][region] + ndsm[region])) - origin[2]
            if top - base < 2.0:
                continue
            for part in getattr(poly, "geoms", [poly]):
                prism = tc.extrude_polygon(part, height=top - base)
                prism.apply_translation([0, 0, base])
                meshes.append(prism)
            n_regions += 1
    log.info("Built %d stepped LoD1.5 blocks", n_regions)
    return trimesh.util.concatenate(meshes) if meshes else None
