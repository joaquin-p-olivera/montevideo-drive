"""Candidates for manual review. Keep OSM road attributes separate from physical signs."""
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


def mapillary():
    west, south, east, north = BOUNDS
    count = 2**14
    def tile(lon, lat):
        return int((lon+180)*count/360), int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)*count/2)
    x0, y0 = tile(west, north)
    x1, y1 = tile(east, south)
    seen = set()
    for x in range(x0, x1+1):
        for y in range(y0, y1+1):
            url = f"https://tiles.mapillary.com/maps/vtp/mly_map_feature_traffic_sign/2/14/{x}/{y}"
            req = Request(url, headers={"Authorization": "OAuth " + os.environ["MAPILLARY_ACCESS_TOKEN"]})
            with urlopen(req, timeout=60) as res:
                layers = decode(res.read(), default_options={"y_coord_down": True})
            for layer in layers.values():
                for f in layer["features"]:
                    px, py = f["geometry"]["coordinates"]
                    lon = (x + px/layer["extent"])*360/count-180
                    lat = math.degrees(math.atan(math.sinh(math.pi*(1-2*(y+py/layer["extent"])/count))))
                    props = f["properties"]
                    key = props.get("id", f["id"])
                    if west < lon < east and south < lat < north and key not in seen:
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
