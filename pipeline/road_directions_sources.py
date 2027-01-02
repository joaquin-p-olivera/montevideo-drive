"""Acquire complete municipal layers and a regional OSM extract for road audits."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
import logging
from pathlib import Path
import shutil
import time
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from pyproj import Transformer

import config
from lidar_catalog import check_response_crs
from regional_wfs import LAYERS

PBF = "https://download.geofabrik.de/south-america/uruguay/uruguay-latest.osm.pbf"
KEYS = {"streets": "gid", "road_inventory": "arco_id"}
LOG = logging.getLogger(__name__)


def layer_url(key):
    workspace, name = LAYERS[key]
    return config.WFS_URL.format(workspace=workspace) + "?" + urlencode({
        "service": "WFS", "version": "2.0.0", "request": "GetFeature",
        "typeNames": f"{workspace}:{name}", "outputFormat": "application/json",
        "srsName": config.CRS, "count": 100000, "sortBy": KEYS[key]})


def checked(key, data):
    check_response_crs(data)
    rows = data["features"]
    # GeoServer repeats feature ids for separate inventory arcs on Av. Italia.
    ids = {r["properties"][KEYS[key]] for r in rows}
    if (data["type"] != "FeatureCollection" or not rows or None in ids or len(ids) != len(rows)
            or int(data["numberMatched"]) != len(rows) or int(data["numberReturned"]) != len(rows)):
        raise ValueError(f"Incomplete or ambiguous municipal layer: {key}")
    return rows


def download(url, path):
    # Parallel workers share a hostname for the two municipal layers. Include
    # the file key, but never the query string, credentials or local directory.
    host = urlsplit(url).hostname
    for attempt in range(3):
        fields = (path.name, host, attempt + 1)
        LOG.info("Road download source=%s host=%s attempt=%d/3 started", *fields)
        start = time.monotonic()
        try:
            with urlopen(Request(url, headers={"User-Agent": "MontevideoDrive/1.0"}), timeout=120) as src:
                with path.open("wb") as dst:
                    shutil.copyfileobj(src, dst)
                if src.headers.get("Content-Length") and path.stat().st_size != int(src.headers["Content-Length"]):
                    raise OSError("Incomplete download")
        except OSError as exc:
            reason = getattr(exc, "reason", exc)
            LOG.warning(
                "Road download source=%s host=%s attempt=%d/3 failed elapsed=%.3fs error=%s",
                *fields, time.monotonic() - start, type(reason if isinstance(reason, Exception) else exc).__name__,
            )
            if attempt == 2:
                raise
            time.sleep(2**attempt)
        else:
            LOG.info("Road download source=%s host=%s attempt=%d/3 complete elapsed=%.3fs",
                     *fields, time.monotonic() - start)
            return


def acquire(folder):
    folder.mkdir(parents=True, exist_ok=False)
    urls = {k+".json": layer_url(k) for k in KEYS}
    urls["uy.osm.pbf"] = PBF

    def one(name):
        path = folder/name
        download(urls[name], path)
        if name.endswith(".json"):
            checked(path.stem, json.loads(path.read_bytes()))
        with path.open("rb") as file:
            return {"source": urls[name], "retrieved": datetime.now(timezone.utc).isoformat(),
                    "sha256": hashlib.file_digest(file, "sha256").hexdigest()}

    with ThreadPoolExecutor(3) as pool:
        meta = dict(zip(urls, pool.map(one, urls)))
    (folder/"sources.json").write_text(json.dumps(meta, indent=2))


def restore(folder):
    meta = json.loads((folder/"sources.json").read_bytes())
    for name in ("streets.json", "road_inventory.json", "uy.osm.pbf"):
        with (folder/name).open("rb") as file:
            if hashlib.file_digest(file, "sha256").hexdigest() != meta[name]["sha256"]:
                raise ValueError(f"Invalid source checksum: {name}")
    return meta, [checked(k, json.loads((folder/(k+".json")).read_bytes())) for k in KEYS]


def highways(path, bounds):
    import osmium
    project = Transformer.from_crs(4326, config.CRS, always_xy=True)
    x, y, u, v = bounds
    west, south, east, north = project.transform_bounds(x-100, y-100, u+100, v+100, direction="INVERSE")
    ways = osmium.FileProcessor(str(path)).with_locations().with_filter(
        osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter("highway"))
    for way in ways:
        if not way.tags.get("name") or len(way.nodes) < 2:
            continue
        pts = [(p.lon, p.lat) for p in way.nodes]
        if (max(a for a, b in pts) < west or min(a for a, b in pts) > east
                or max(b for a, b in pts) < south or min(b for a, b in pts) > north):
            continue
        tags = {k: v for k, v in way.tags if k in ("highway", "name", "junction", "area", "construction")
                or k.split(":")[0] in ("oneway", "access", "motor_vehicle", "motorcar", "vehicle",
                                       "maxheight", "maxweight", "maxwidth", "barrier")}
        yield {"id": way.id, "name": tags["name"], "date": way.timestamp.date().isoformat(), "tags": tags,
               "points": list(project.itransform(pts))}
