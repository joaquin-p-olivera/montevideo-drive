"""Download recent Mapillary photos of the blocks being modelled next (runs in GitHub Actions).

The photos are reference material for modelling by hand, like the Solano pilot: they are uploaded as a
short-lived workflow artifact and never committed, published or shipped with the game.
"""
import json
import os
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
OUT = Path("mapillary-blocks")


def get(url):
    with urlopen(Request(url, headers={"Authorization": "OAuth " + TOKEN}), timeout=60) as r:
        return json.load(r)


def main():
    OUT.mkdir(exist_ok=True)
    index = {}
    for name, bbox in BLOCKS.items():
        fields = "id,captured_at,computed_geometry,computed_compass_angle,is_pano,thumb_1024_url"
        url = "https://graph.mapillary.com/images?" + urlencode({"bbox": ",".join(map(str, bbox)), "fields": fields, "limit": 2000})
        images = get(url).get("data", [])
        images = [i for i in images if not i.get("is_pano") and i.get("computed_geometry")]
        images.sort(key=lambda i: i.get("captured_at") or 0, reverse=True)
        # newest first, but spread over the block: keep at most one photo per ~6 m cell and heading sector
        seen, chosen = set(), []
        for i in images:
            lon, lat = i["computed_geometry"]["coordinates"]
            key = (round(lon / 0.00007), round(lat / 0.00006), int((i.get("computed_compass_angle") or 0) // 45))
            if key in seen:
                continue
            seen.add(key)
            chosen.append(i)
            if len(chosen) >= PER_BLOCK:
                break
        folder = OUT / name
        folder.mkdir(exist_ok=True)
        meta = []
        for i in chosen:
            thumb = i.get("thumb_1024_url")
            if not thumb or urlsplit(thumb).scheme != "https":
                continue
            try:
                with urlopen(thumb, timeout=60) as r:
                    data = r.read(10_000_001)
            except Exception:  # noqa: BLE001
                continue
            if not data.startswith(b"\xff\xd8"):
                continue
            (folder / f"{i['id']}.jpg").write_bytes(data)
            meta.append({k: i.get(k) for k in ("id", "captured_at", "computed_geometry", "computed_compass_angle")})
        index[name] = meta
        print(name, "images", len(images), "downloaded", len(meta))
    (OUT / "index.json").write_text(json.dumps(index, indent=1))


if __name__ == "__main__":
    main()
