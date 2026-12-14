"""Split LiDAR building areas by municipal parcels to get per-parcel building footprints.

Outputs (gis/): footprints.gpkg (EPSG:5382, with LiDAR height stats per footprint), sector.laz (clipped points),
compare.png (parcels vs LiDAR class 6) and stats in the log.
"""
import json
import logging
import sys

import geopandas as gpd
import laspy
import matplotlib
import numpy as np
from rasterio import features
from rasterio.transform import from_origin
from scipy import ndimage
from shapely.geometry import box, shape

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

import config  # noqa: E402
import lidar_analysis as la  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("footprints")

LAZ = config.TILES[0]
PROTO_DIR = config.WORK_DIR / "prototype"  # single-sector prototype outputs
SECTOR = (580150.0, 6138090.0, 580350.0, 6138290.0)
CRS = "EPSG:5382"
MIN_PIECE = 10.0  # m²


def load_layer(name):
    """Read a downloaded WFS GeoJSON (EPSG:32721, identical to 5382 here) and clip to the sector."""
    gdf = gpd.read_file(config.WFS_DIR / f"{name}.geojson").set_crs(CRS, allow_override=True)
    return gdf.clip(box(*SECTOR))


def building_mask_polygons(rasters):
    """Polygonize the LiDAR class-6 mask (light morphological cleanup) with mean nDSM per cell kept aside."""
    mask = ndimage.binary_opening(ndimage.binary_closing(rasters["building_hits"] > 0, iterations=1), iterations=1)
    tr = from_origin(rasters["bounds"][0], rasters["bounds"][3], la.CELL_SIZE, la.CELL_SIZE)
    polys = [shape(g) for g, v in features.shapes(mask.astype(np.uint8), mask=mask, transform=tr) if v == 1]
    return gpd.GeoDataFrame(geometry=polys, crs=CRS), mask, tr


def fill_and_close(geom, max_hole=60.0, radius=0.75):
    """Close small gaps and drop interior holes < max_hole m² (unclassified roof patches), then simplify."""
    from shapely.geometry import MultiPolygon, Polygon
    g = geom.buffer(radius, join_style=2).buffer(-radius, join_style=2)
    parts = g.geoms if isinstance(g, MultiPolygon) else [g]
    fixed = [Polygon(p.exterior, [h for h in p.interiors if Polygon(h).area >= max_hole]) for p in parts if not p.is_empty]
    return (MultiPolygon(fixed) if len(fixed) > 1 else fixed[0]).simplify(0.3) if fixed else g


def height_stats(gdf, rasters, tr):
    """Median and 98th percentile LiDAR height above ground per footprint."""
    ndsm = ndimage.median_filter(rasters["ndsm"], size=3)
    shape_ = ndsm.shape
    med, p98, ground = [], [], []
    for geom in gdf.geometry:
        m = features.geometry_mask([geom], out_shape=shape_, transform=tr, invert=True)
        h = ndsm[m]
        med.append(float(np.median(h)) if h.size else np.nan)
        p98.append(float(np.percentile(h, 98)) if h.size else np.nan)
        ground.append(float(np.percentile(rasters["dtm_filled"][m], 10)) if h.size else np.nan)
    gdf["h_median"], gdf["h_p98"], gdf["ground_z"] = np.round(med, 2), np.round(p98, 2), np.round(ground, 2)
    return gdf


def write_sector_laz(path_in, path_out):
    """Clip the tile to the sector (+10 m margin) for Roofer."""
    las = laspy.read(path_in)
    m = (las.x >= SECTOR[0] - 10) & (las.x < SECTOR[2] + 10) & (las.y >= SECTOR[1] - 10) & (las.y < SECTOR[3] + 10)
    m &= ~np.isin(np.asarray(las.classification), la.NOISE_CLASSES)
    out = laspy.LasData(las.header)
    out.points = las.points[m]
    out.write(path_out)
    log.info("Sector LAZ: %d points -> %s", int(m.sum()), path_out)


def plot_compare(parcels, lidar_polys, footprints, path):
    """Parcels over LiDAR building class, and resulting per-parcel footprints."""
    fig, axes = plt.subplots(1, 2, figsize=(16, 8))
    lidar_polys.plot(ax=axes[0], color="#ff5c8a", alpha=0.6)
    parcels.boundary.plot(ax=axes[0], color="#0a2540", linewidth=0.6)
    axes[0].set_title("Clase edificio del LiDAR (rosa) + parcelas de la Intendencia")
    footprints.plot(ax=axes[1], column="h_p98", cmap="viridis", legend=True, legend_kwds={"label": "altura p98 (m)"})
    footprints.boundary.plot(ax=axes[1], color="white", linewidth=0.4)
    axes[1].set_title(f"Huellas por parcela: {len(footprints)} (antes {len(lidar_polys)} manchas)")
    for ax in axes:
        ax.set_xlim(SECTOR[0], SECTOR[2]); ax.set_ylim(SECTOR[1], SECTOR[3]); ax.set_aspect("equal")
        ax.ticklabel_format(useOffset=False, style="plain"); ax.tick_params(labelsize=7)
    fig.tight_layout(); fig.savefig(path, dpi=110); plt.close(fig)


def main():
    meta, _ = la.read_header(LAZ)
    pts = la.load_points(LAZ)
    m = (pts["x"] >= SECTOR[0]) & (pts["x"] < SECTOR[2]) & (pts["y"] >= SECTOR[1]) & (pts["y"] < SECTOR[3])
    rasters = la.rasterize(pts, meta, mask=m, bounds=SECTOR)

    parcels = load_layer("cb_v_mdg_parcelas_citim")
    lidar_polys, mask, tr = building_mask_polygons(rasters)
    lidar_area = lidar_polys.area.sum()
    in_parcels = gpd.overlay(lidar_polys, parcels[["padron", "ph", "geometry"]], how="intersection")
    footprints = in_parcels[in_parcels.area >= MIN_PIECE].explode(index_parts=False).reset_index(drop=True)
    footprints = footprints[footprints.area >= MIN_PIECE].copy()
    footprints["geometry"] = footprints.geometry.apply(fill_and_close)
    footprints = height_stats(footprints, rasters, tr)
    footprints = footprints[footprints["h_median"] > 2.0].reset_index(drop=True)
    footprints["fid_b"] = np.arange(len(footprints))

    log.info("Parcels in sector: %d (with PH: %d)", len(parcels), int((parcels["ph"].astype(str).str.upper().isin(["S", "SI", "1", "TRUE"])).sum()))
    log.info("LiDAR building blobs: %d, area %.0f m²; inside parcels: %.1f%%", len(lidar_polys), lidar_area,
             100 * in_parcels.area.sum() / lidar_area)
    log.info("Per-parcel footprints: %d (median area %.0f m², tallest p98 %.1f m)", len(footprints),
             footprints.area.median(), footprints["h_p98"].max())
    PROTO_DIR.mkdir(parents=True, exist_ok=True)
    footprints.to_file(PROTO_DIR / "footprints.gpkg", layer="footprints", driver="GPKG")
    plot_compare(parcels, lidar_polys, footprints, PROTO_DIR / "compare.png")
    write_sector_laz(LAZ, str(PROTO_DIR / "sector.laz"))


if __name__ == "__main__":
    main()
