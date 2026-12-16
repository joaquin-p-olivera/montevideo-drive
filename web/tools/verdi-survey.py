"""Keep one recent non-panoramic view per direction and 6 m of street.

Run from the repository root, after mapillary_survey.py. The output uses
the standard gallery input format. Do not ship imagery or signed URLs.
"""
import json
from math import hypot
from pathlib import Path

from pyproj import Transformer


def select(images):
    project = Transformer.from_crs(4326, 5382, always_xy=True)
    bins = {}
    for item in sorted(images, key=lambda i: i.get("captured_at") or 0, reverse=True):
        gps = item.get("computed_geometry")
        heading = item.get("computed_compass_angle")
        if not gps or item.get("is_pano") or heading is None:
            continue
        e, n = project.transform(*gps["coordinates"])
        x, y = e - 580350, n - 6137950
        for street, a, b, c, d in [("verdi", -34.22, 116.74, 110.99, 224.29),
                                    ("mahoma", 16.07, 49.04, 160.21, 158.45)]:
            length = hypot(c-a, d-b)
            u, v = (c-a)/length, (d-b)/length
            along = (x-a)*u + (y-b)*v
            offset = (y-b)*u - (x-a)*v
            if -9 <= along <= length+9 and abs(offset) < 12:
                key = street, round(along/6), round(heading/45) % 8
                bins.setdefault(key, dict(item, street=street, along=round(along, 2),
                                          offset=round(offset, 2)))
    return list(bins.values())


if __name__ == "__main__":
    path = Path("mapillary-survey.json")
    source = json.loads(path.read_text())
    if source["truncated"]:
        raise SystemExit("Incomplete Mapillary coverage. Split the search area before reviewing.")
    selected = select(source["images"])
    for name in ("verdi", "mahoma"):
        print(name, sum(p["street"] == name for p in selected))
    path.write_text(json.dumps({"images": selected, "truncated": source["truncated"]}))
