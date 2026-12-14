"""Download the LiDAR 2024 tiles that cover the demo area, using the municipal tile index (WFS layer fa_sig_lidar2024_v4).

Tiles already present in data/lidar/ are skipped. Run fetch_wfs.py first (it downloads the index).
"""
import json
import logging
import urllib.request

from shapely.geometry import box, shape

import config

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("fetch_lidar")

INDEX_LAYER = "fa_sig_lidar2024_v4"
CHUNK = 1 << 20


def tiles_for_area(index_path, area):
    """(sheet name, download url) for every index cell that intersects the area."""
    features = json.loads(index_path.read_text())["features"]
    hits = [(f["properties"]["HOJA"], f["properties"]["enlace_lid"]) for f in features
            if shape(f["geometry"]).intersects(area)]
    return sorted(set(hits))


def download(url, dest):
    tmp = dest.with_suffix(".part")
    with urllib.request.urlopen(url, timeout=300) as res, open(tmp, "wb") as fh:
        total = int(res.headers.get("Content-Length") or 0)
        done, next_log = 0, 0.0
        while chunk := res.read(CHUNK):
            fh.write(chunk)
            done += len(chunk)
            if total and done / total >= next_log:
                log.info("  %s: %.0f%% of %.0f MB", dest.name, 100 * done / total, total / 1e6)
                next_log += 0.25
    tmp.rename(dest)


def main():
    config.LIDAR_DIR.mkdir(parents=True, exist_ok=True)
    index_path = config.WFS_DIR / f"{INDEX_LAYER}.geojson"
    tiles = tiles_for_area(index_path, box(*config.BBOX))
    log.info("Tiles covering the area: %s", [t[0] for t in tiles])
    for sheet, url in tiles:
        dest = config.LIDAR_DIR / f"LIDAR_MVD_2024_{sheet}.laz"
        if dest.exists():
            log.info("%s already present", dest.name)
            continue
        log.info("Downloading %s", dest.name)
        download(url, dest)
    log.info("LiDAR tiles ready in %s", config.LIDAR_DIR)


if __name__ == "__main__":
    main()
