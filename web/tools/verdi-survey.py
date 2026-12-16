"""Keep one recent non-panoramic view per direction and 6 m of street.

Run from the repository root, after mapillary_survey.py. The output uses
the standard gallery input format. Do not ship imagery or signed URLs.
"""
import argparse
import json
from math import hypot
from pathlib import Path

from pyproj import Transformer


CORRIDORS = {
    "buceo-oeste": [("verdi-oeste", -300.79, -53.68, -105.88, 71.39),
                    ("verdi-este", -105.88, 71.39, -34.22, 116.74),
                    ("espinosa-sur", -44.67, -23.52, -161.64, 161.67),
                    ("espinosa-centro", -185.1, 147.02, -251.57, 232.57),
                    ("espinosa-norte", -251.57, 232.57, -354.06, 363.75),
                    ("ramos-oeste", -492.13, 172.65, -309.82, 307.65),
                    ("ramos-este", -309.82, 307.65, -225.04, 372.58)],
    "verdi-mahoma": [("verdi", -34.22, 116.74, 110.99, 224.29),
                     ("mahoma", 16.07, 49.04, 160.21, 158.45)],
    "arrascaeta": [("rivera-verdi", 28.97, 276.87, 110.99, 224.29),
                   ("verdi-mahoma", 110.99, 224.29, 159.95, 157.01),
                   ("mahoma-rambla", 159.9, 157.08, 242.07, 52.31)],
}


def select(images, area="verdi-mahoma"):
    project = Transformer.from_crs(4326, 5382, always_xy=True)
    bins = {}
    seen = set()
    for item in sorted(images, key=lambda i: i.get("captured_at") or 0, reverse=True):
        gps = item.get("computed_geometry")
        heading = item.get("computed_compass_angle")
        if not gps or item.get("is_pano") or heading is None:
            continue
        e, n = project.transform(*gps["coordinates"])
        x, y = e - 580350, n - 6137950
        # Choose the closest finite segment before checking occupancy.
        # Otherwise an older shot in a full bin can leak into the next
        # block through the overlap at the junction.
        candidates = []
        for street, a, b, c, d in CORRIDORS[area]:
            length = hypot(c-a, d-b)
            u, v = (c-a)/length, (d-b)/length
            along = (x-a)*u + (y-b)*v
            offset = (y-b)*u - (x-a)*v
            if -9 <= along <= length+9 and abs(offset) < 12:
                distance = hypot(offset, max(0, -along, along-length))
                candidates.append((distance, street, along, offset))
        if not candidates or item["id"] in seen:
            continue
        _, street, along, offset = min(candidates)
        key = street, round(along/6), round(heading/45) % 8
        if key not in bins:
            bins[key] = dict(item, street=street, along=round(along, 2),
                             offset=round(offset, 2))
            seen.add(item["id"])
    return list(bins.values())


if __name__ == "__main__":
    path = Path("mapillary-survey.json")
    source = json.loads(path.read_text())
    if source["truncated"]:
        raise SystemExit("Incomplete Mapillary coverage. Split the search area before reviewing.")
    parser = argparse.ArgumentParser()
    parser.add_argument("--area", choices=CORRIDORS, default="verdi-mahoma")
    area = parser.parse_args().area
    selected = select(source["images"], area)
    if not selected:
        raise SystemExit(f"No matching cameras in {area}")
    for name, *_ in CORRIDORS[area]:
        print(name, sum(p["street"] == name for p in selected))
    path.write_text(json.dumps({"images": selected, "truncated": source["truncated"]}))
