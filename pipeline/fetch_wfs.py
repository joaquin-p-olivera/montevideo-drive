"""Download the municipal WFS layers used by the pipeline, clipped to the demo area (plus a margin).

Source: Intendencia de Montevideo GeoServer (https://montevideo.gub.uy/app/geoserver). Output: data/wfs/<layer>.geojson
"""
import json
import logging
import urllib.parse
import urllib.request

import config

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("fetch_wfs")


def build_url(workspace, layer, bbox):
    params = {
        "service": "WFS", "version": "2.0.0", "request": "GetFeature",
        "typeNames": f"{workspace}:{layer}", "outputFormat": "application/json",
        "srsName": "EPSG:32721", "bbox": ",".join(f"{v:.1f}" for v in bbox) + ",EPSG:32721",
    }
    return config.WFS_URL.format(workspace=workspace) + "?" + urllib.parse.urlencode(params)


def fetch_layer(workspace, layer, bbox):
    url = build_url(workspace, layer, bbox)
    with urllib.request.urlopen(url, timeout=120) as res:
        data = json.load(res)
    out = config.WFS_DIR / f"{layer}.geojson"
    out.write_text(json.dumps(data))
    log.info("%s:%s -> %d features (%s)", workspace, layer, len(data.get("features", [])), out.name)


def main():
    config.WFS_DIR.mkdir(parents=True, exist_ok=True)
    m = config.WFS_MARGIN_M
    x0, y0, x1, y1 = config.BBOX
    bbox = (x0 - m, y0 - m, x1 + m, y1 + m)
    for workspace, layers in config.WFS_LAYERS.items():
        for layer in layers:
            fetch_layer(workspace, layer, bbox)
    log.info("WFS download complete: %s", config.WFS_DIR)


if __name__ == "__main__":
    main()
