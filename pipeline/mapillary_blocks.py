"""Download recent Mapillary photos of the blocks being modelled next, and a sample of the whole map for facade
colours (runs in GitHub Actions).

The photos are reference material for modelling by hand, like the Solano pilot: they are uploaded as a
short-lived workflow artifact and never committed, published or shipped with the game.
"""
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

TOKEN = os.environ["MAPILLARY_ACCESS_TOKEN"]
# lon/lat boxes: Rambla front between Solano Lopez and Arrascaeta; Av. Rivera from Solano Lopez to Ambrosio Velazco
BLOCKS = {
    "rambla": [-56.11969, -34.89813, -56.11774, -34.89695],
    "rivera": [-56.12169, -34.89598, -56.11820, -34.89415],
}
PER_BLOCK = 120
# whole playable map (config.BBOX in lon/lat), fetched in tiles because one bbox query returns at most 2000 images
MAP_BBOX = [-56.12655, -34.90225, -56.11460, -34.89313]
MAP_TILES = 5
MAP_MAX = 4500
MAP_CELL = (0.00008, 0.000065)   # ~7 m
FIELDS = ("id,captured_at,computed_geometry,computed_compass_angle,is_pano,thumb_1024_url,camera_parameters,"
          "camera_type,width,height,computed_rotation,sequence")
META = ("id", "captured_at", "computed_geometry", "computed_compass_angle", "camera_parameters", "camera_type", "width",
        "height", "computed_rotation", "sequence")
OUT = Path("mapillary-blocks")


def get(url):
    with urlopen(Request(url, headers={"Authorization": "OAuth " + TOKEN}), timeout=60) as r:
        return json.load(r)


def query(bbox):
    url = "https://graph.mapillary.com/images?" + urlencode({"bbox": ",".join(map(str, bbox)), "fields": FIELDS, "limit": 2000})
    try:
        images = get(url).get("data", [])
    except Exception as e:  # noqa: BLE001
        print("query failed", bbox, e)
        return []
    return [i for i in images if not i.get("is_pano") and i.get("computed_geometry")]


def spread(images, cell, sector, limit):
    """Newest first, but spread out: at most one photo per cell and heading sector."""
    images = sorted(images, key=lambda i: i.get("captured_at") or 0, reverse=True)
    seen, chosen = set(), []
    for i in images:
        lon, lat = i["computed_geometry"]["coordinates"]
        key = (round(lon / cell[0]), round(lat / cell[1]), int((i.get("computed_compass_angle") or 0) // sector))
        if key in seen:
            continue
        seen.add(key)
        chosen.append(i)
        if len(chosen) >= limit:
            break
    return chosen


def map_images():
    x0, y0, x1, y1 = MAP_BBOX
    found = {}
    for a in range(MAP_TILES):
        for b in range(MAP_TILES):
            tile = [x0 + (x1 - x0) * a / MAP_TILES, y0 + (y1 - y0) * b / MAP_TILES,
                    x0 + (x1 - x0) * (a + 1) / MAP_TILES, y0 + (y1 - y0) * (b + 1) / MAP_TILES]
            for i in query(tile):
                found[i["id"]] = i
    print("map images", len(found))
    return spread(list(found.values()), MAP_CELL, 90, MAP_MAX)


def main():
    OUT.mkdir(exist_ok=True)
    index = {}
    sets = {name: spread(query(bbox), (0.00007, 0.00006), 45, PER_BLOCK) for name, bbox in BLOCKS.items()}
    sets["map"] = map_images()
    for name, chosen in sets.items():
        folder = OUT / name
        folder.mkdir(exist_ok=True)

        def fetch(i, folder=folder):
            thumb = i.get("thumb_1024_url")
            if not thumb or urlsplit(thumb).scheme != "https":
                return None
            try:
                with urlopen(thumb, timeout=60) as r:
                    data = r.read(10_000_001)
            except Exception:  # noqa: BLE001
                return None
            if not data.startswith(b"\xff\xd8"):
                return None
            (folder / f"{i['id']}.jpg").write_bytes(data)
            return {k: i.get(k) for k in META}

        with ThreadPoolExecutor(max_workers=16) as pool:   # one by one took ~40 min for the map sample
            meta = [m for m in pool.map(fetch, chosen) if m is not None]
        index[name] = meta
        print(name, "chosen", len(chosen), "downloaded", len(meta))
    (OUT / "index.json").write_text(json.dumps(index, indent=1))


if __name__ == "__main__":
    main()
