"""Reference data for traffic signals and road markings in the Buceo demo area (runs in GitHub Actions).

- OpenStreetMap (Overpass): traffic-signal nodes, signalised crossings and the lane tags of the roads.
- Mapillary map features (detections aggregated over many photos): traffic lights and zebra crossings.
Writes signals-survey.json; nothing here is shipped with the game, it is used to check our own data.
"""
import json
import logging
import os
import time
import urllib.parse
import urllib.request

log = logging.getLogger("signals")
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")

# lon/lat bounds of the 1100 x 1000 m area around (580350, 6137950) EPSG:5382, with a small margin
WEST, SOUTH, EAST, NORTH = -56.1275, -34.9030, -56.1140, -34.8925
OVERPASS = "https://overpass-api.de/api/interpreter"
MAPILLARY = "https://graph.mapillary.com/map_features"
LIGHTS = ["object--traffic-light--general-upright", "object--traffic-light--general-horizontal",
          "object--traffic-light--general-single", "object--traffic-light--pedestrians",
          "object--traffic-light--cyclists", "object--traffic-light--other"]
MARKINGS = ["marking--discrete--crosswalk-zebra", "marking--discrete--stop-line"]


def http_json(url, data=None, tries=4):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": "montevideo-drive-survey"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001 - retry any transport error
            log.warning("attempt %d failed for %s: %s", k + 1, url.split("?")[0], e)
            time.sleep(5 * (k + 1))
    raise RuntimeError(f"giving up on {url.split('?')[0]}")


def overpass():
    bbox = f"{SOUTH},{WEST},{NORTH},{EAST}"
    query = f"""[out:json][timeout:90];
(
  node["highway"="traffic_signals"]({bbox});
  node["crossing"="traffic_signals"]({bbox});
  node["highway"="crossing"]({bbox});
  way["highway"~"^(primary|secondary|tertiary|residential|unclassified|trunk|living_street)$"]({bbox});
);
out geom tags;"""
    data = http_json(OVERPASS, urllib.parse.urlencode({"data": query}).encode())
    log.info("overpass elements %d", len(data.get("elements", [])))
    return data["elements"]


def mapillary(token):
    out = []
    nx, ny = 3, 3
    for i in range(nx):
        for j in range(ny):
            w = WEST + (EAST - WEST) * i / nx
            e = WEST + (EAST - WEST) * (i + 1) / nx
            s = SOUTH + (NORTH - SOUTH) * j / ny
            n = SOUTH + (NORTH - SOUTH) * (j + 1) / ny
            params = {"access_token": token, "fields": "id,object_value,geometry,first_seen_at,last_seen_at",
                      "bbox": f"{w},{s},{e},{n}", "object_values": ",".join(LIGHTS + MARKINGS), "limit": 2000}
            url = MAPILLARY + "?" + urllib.parse.urlencode(params)
            while url:
                page = http_json(url)
                out += page.get("data", [])
                url = page.get("paging", {}).get("next")
    seen, unique = set(), []
    for f in out:
        if f["id"] not in seen:
            seen.add(f["id"])
            unique.append(f)
    log.info("mapillary features %d", len(unique))
    return unique


def main():
    result = {"bbox": [WEST, SOUTH, EAST, NORTH]}
    try:
        result["osm"] = overpass()
    except Exception as e:  # noqa: BLE001
        log.error("overpass failed: %s", e)
        result["osm_error"] = str(e)
    token = os.environ.get("MAPILLARY_ACCESS_TOKEN")
    if token:
        try:
            result["mapillary"] = mapillary(token)
        except Exception as e:  # noqa: BLE001
            log.error("mapillary failed: %s", e)
            result["mapillary_error"] = str(e)
    else:
        log.warning("no MAPILLARY_ACCESS_TOKEN: skipping Mapillary")
    with open("signals-survey.json", "w") as f:
        json.dump(result, f)
    log.info("wrote signals-survey.json")


if __name__ == "__main__":
    main()
