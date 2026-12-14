"""Shared settings for the data pipeline: demo area, input tiles and folder layout.

Every folder can be moved with the MVD_DATA_DIR environment variable (default: <repo>/data).
"""
import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("MVD_DATA_DIR", REPO_ROOT / "data"))

LIDAR_DIR = DATA_DIR / "lidar"      # input: Intendencia de Montevideo LiDAR 2024 tiles (.laz)
WFS_DIR = DATA_DIR / "wfs"          # input: municipal WFS layers clipped to the area (GeoJSON)
WORK_DIR = DATA_DIR / "work"        # intermediate rasters, footprints, Roofer output, meshes
WEB_ASSETS_DIR = REPO_ROOT / "web" / "public" / "assets"  # output consumed by the web viewer

CRS = "EPSG:5382"  # SIRGAS-ROU98 / UTM 21S (same grid as EPSG:32721 here)
BBOX = (580000.0, 6137450.0, 580400.0, 6138330.0)  # More Buceo -> Playa del Buceo
TILE_NAMES = ["LIDAR_MVD_2024_J-29-C-4-N-7.laz", "LIDAR_MVD_2024_J-29-C-4-P-1.laz"]
TILES = [str(LIDAR_DIR / name) for name in TILE_NAMES]

WFS_URL = "https://montevideo.gub.uy/app/geoserver/{workspace}/ows"
WFS_LAYERS = {
    "mapstore-base": ["cb_v_mdg_parcelas_citim", "cb_v_sig_aceras", "cb_v_sig_vias", "cb_v_sig_vias_peatonales",
                      "cb_v_sig_manzanas_materializadas", "cb_v_sig_espacios_publicos", "cb_AceraRambla", "cb_RocasRambla"],
    "mapstore-tematicas": ["ssmm_v_sig_arboles", "ssmm_v_utap_luminaria", "ssmm_contenedores_domiciliarios",
                           "vyt_v_uptu_ubic_paradas_con_horarios"],
}
WFS_MARGIN_M = 60.0

ROOFER_BIN = os.environ.get("ROOFER_BIN", "roofer")
