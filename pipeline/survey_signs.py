"""Fetch review candidates only. A posted limit and a road attribute are different evidence."""
import json
import os
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import URLError

BOUNDS = (-56.1275, -34.903, -56.114, -34.8925)


def query(url, params, oauth=False):
    headers = {"User-Agent": "montevideo-drive-sign-survey"}
    if oauth:
        headers["Authorization"] = "OAuth " + os.environ["MAPILLARY_ACCESS_TOKEN"]
    req = (Request(url + "?" + urlencode(params), headers=headers) if oauth else
           Request(url, data=urlencode(params).encode(), headers=headers))
    with urlopen(req, timeout=65) as res:
        return json.load(res)


def survey():
    w, s, e, n = BOUNDS
    bbox = f"{s},{w},{n},{e}"
    data = f"""[out:json][timeout:40];(
      node["highway"~"^(give_way|stop|speed_camera)$"]({bbox});
      node["traffic_sign"]({bbox});
      way["highway"]["maxspeed"]({bbox});
    );out geom;"""
    errors = {}
    for host in ["overpass-api.de", "overpass.kumi.systems", "overpass.private.coffee"]:
        try:
            result = query(f"https://{host}/api/interpreter", {"data": data})
            Path("signs-osm.json").write_text(json.dumps(result["elements"]))
            print("OSM features", len(result["elements"]))
            break
        except (URLError, TimeoutError, ValueError) as err:
            errors[host] = [type(err).__name__, getattr(err, "code", None)]
            Path("signs-status.json").write_text(json.dumps(errors))
    signs = {}
    for i in range(2):
        for j in range(2):
            x, y = w+i*(e-w)/2, s+j*(n-s)/2
            params = {"bbox": f"{x},{y},{x+(e-w)/2},{y+(n-s)/2}",
                      "fields": "id,object_value,geometry,first_seen_at,last_seen_at", "limit": 2000}
            try:
                page = query("https://graph.mapillary.com/traffic_signs", params, True)
            except (URLError, TimeoutError, ValueError) as err:
                errors["mapillary"] = [type(err).__name__, getattr(err, "code", None)]
                Path("signs-status.json").write_text(json.dumps(errors))
                if not Path("signs-osm.json").exists():
                    raise
                print("::warning::Mapillary unavailable, OSM only")
                return
            for feature in page["data"]:
                signs[feature["id"]] = feature
            if page.get("paging", {}).get("next"):
                raise RuntimeError("Subdivide the survey before using incomplete results")
    Path("signs-mapillary.json").write_text(json.dumps(list(signs.values())))
    print("Mapillary features", len(signs))


if __name__ == "__main__":
    survey()
