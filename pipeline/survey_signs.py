"""Candidates for manual review. Keep OSM road attributes separate from physical signs."""
from concurrent.futures import ThreadPoolExecutor
import json
import math
import os
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from mapbox_vector_tile import decode

BOUNDS = (-56.1275, -34.903, -56.114, -34.8925)


def osm():
    url = "https://api.openstreetmap.org/api/0.6/map.json?" + urlencode({"bbox": ",".join(map(str, BOUNDS))})
    with urlopen(Request(url, headers={"User-Agent": "MontevideoDrive/1.0"}), timeout=90) as res:
        elements = json.load(res)["elements"]
    for e in elements:
        tags = e.get("tags", {})
        if e["type"] == "node" and ("traffic_sign" in tags or tags.get("highway") in {"stop", "give_way", "speed_camera"}):
            yield {k: e[k] for k in ("id", "lat", "lon", "tags")}
        if e["type"] == "way" and "highway" in tags and "name" in tags:
            yield {"way": e["id"], "tags": {k: tags[k] for k in ("name", "maxspeed", "oneway") if k in tags}}


def mapillary(bounds=(BOUNDS,)):
    count = 2**14

    def tile(lon, lat):
        return int((lon+180)*count/360), int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)*count/2)

    def download(coords):
        x, y = coords
        url = f"https://tiles.mapillary.com/maps/vtp/mly_map_feature_traffic_sign/2/14/{x}/{y}"
        req = Request(url + "?" + urlencode({"access_token": os.environ["MAPILLARY_ACCESS_TOKEN"]}))
        with urlopen(req, timeout=60) as res:
            return coords, decode(res.read(), default_options={"y_coord_down": True})

    coverage = {}
    for west, south, east, north in bounds:
        x0, y0 = tile(west, north)
        x1, y1 = tile(east, south)
        for x in range(x0, x1+1):
            for y in range(y0, y1+1):
                coverage.setdefault((x, y), []).append((west, south, east, north))
    seen = set()
    with ThreadPoolExecutor(3) as pool:
        for (x, y), layers in pool.map(download, sorted(coverage)):
            for layer in layers.values():
                for f in layer["features"]:
                    px, py = f["geometry"]["coordinates"]
                    lon = (x + px/layer["extent"])*360/count-180
                    lat = math.degrees(math.atan(math.sinh(math.pi*(1-2*(y+py/layer["extent"])/count))))
                    props = f["properties"]
                    key = props.get("id") or f["id"]
                    if key in seen or not any(w <= lon <= e and s <= lat <= n
                                              for w, s, e, n in coverage[x, y]):
                        continue
                    seen.add(key)
                    yield {"id": key, "lon": lon, "lat": lat, "value": props.get("value"),
                           "last_seen_at": props.get("last_seen_at")}


if __name__ == "__main__":
    completed = 0
    for source in (osm, mapillary):
        try:
            rows = list(source())
        except Exception as err:
            print("::warning::", source.__name__, type(err).__name__, getattr(err, "code", None))
            continue
        print(source.__name__, len(rows))
        Path(f"signs-{source.__name__}.json").write_text(json.dumps(rows))
        completed += 1
    if not completed:
        raise SystemExit("No sources available")
