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
BBOX = (579800.0, 6137450.0, 580900.0, 6138450.0)  # Buceo: More Buceo, the port area and the rambla / Playa del Buceo


def tiles():
    """LiDAR tiles in data/lidar/ (fetch_lidar.py downloads the ones covering BBOX)."""
    return sorted(str(p) for p in LIDAR_DIR.glob("LIDAR_MVD_2024_*.laz"))


TILES = tiles()

WFS_URL = "https://montevideo.gub.uy/app/geoserver/{workspace}/ows"
WFS_LAYERS = {
    "mapstore-base": ["cb_v_mdg_parcelas_citim", "cb_v_sig_aceras", "cb_v_sig_vias", "cb_v_sig_vias_peatonales",
                      "cb_v_sig_manzanas_materializadas", "cb_v_sig_espacios_publicos", "cb_AceraRambla", "cb_RocasRambla",
                      "cb_v_sig_cruces_montevideo", "cb_v_mdg_accesos_puerta"],
    "mapstore-tematicas": ["ssmm_v_sig_arboles", "ssmm_v_utap_luminaria", "ssmm_contenedores_domiciliarios",
                           "vyt_v_uptu_ubic_paradas_con_horarios", "vyt_v_sig_inventario_vial", "fa_sig_lidar2024_v4", "vyt_bi_bicicletarios",
                           "ssmm_palmeras_mvd_Publico", "ssmm_v_utap_tramo_linea", "ugc_escaparates", "ic_v_ce_permisos_construccion_geom"],
}
WFS_MARGIN_M = 60.0

ROOFER_BIN = os.environ.get("ROOFER_BIN", "roofer")
