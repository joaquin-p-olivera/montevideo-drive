"""Distinguish unmapped footways from sidewalk area clipped by block polygons."""
import json
from time import sleep

from shapely.geometry import shape, box
from shapely.ops import unary_union

import config
from fetch_wfs import fetch_layer


def read(name):
    path = config.WFS_DIR / (name + ".geojson")
    for attempt in range(3):
        if path.exists():
            break
        try:
            fetch_layer("mapstore-base", name, config.BBOX)
        except OSError:
            if attempt == 2:
                raise
            sleep(3)
    rows = json.loads(path.read_text())["features"]
    return unary_union([shape(row["geometry"]).buffer(0) if "Polygon" in row["geometry"]["type"]
                        else shape(row["geometry"]) for row in rows if row.get("geometry")])


if __name__ == "__main__":
    config.WFS_DIR.mkdir(exist_ok=True, parents=True)
    blocks = read("cb_v_sig_manzanas_materializadas")
    walks = read("cb_v_sig_aceras").union(read("cb_AceraRambla"))
    kept = walks.difference(blocks)
    paths = read("cb_v_sig_vias_peatonales")
    # Survey windows in metres around the reported views. The export origin
    # is the centre of the municipal grid, with north positive.
    origin = (580350, 6137950)
    for name, x, y in [("Pereyra", -266, -95), ("Rambla", -65, -62),
                       ("Split", -311, -303), ("Batlle", -410, 15), ("Rivera", -109, 187)]:
        cx, cy = origin[0] + x, origin[1] + y
        window = box(cx - 40, cy - 40, cx + 40, cy + 40)
        print(name, "within 80m square: surveyed m2, retained m2, pedestrian layer length m",
              round(walks.intersection(window).area), round(kept.intersection(window).area),
              round(paths.intersection(window).length))

    # Print only public road identifiers and clipped lines in local metres.
    # This allows direct overlay on the playable map without reprojection.
    rows = json.loads((config.WFS_DIR / "cb_v_sig_vias_peatonales.geojson").read_text())["features"]
    print("Walkfields", json.dumps(rows[0]["properties"]))
    coastal = box(origin[0] - 550, origin[1] - 500, origin[0] + 120, origin[1] + 128)
    for row in rows:
        line = shape(row["geometry"]).intersection(coastal)
        if line.is_empty:
            continue
        for part in getattr(line, "geoms", [line]):
            if part.geom_type == "LineString" and part.length > 1:
                path = [[round(x - origin[0], 2), round(y - origin[1], 2)]
                        for x, y, *_ in part.simplify(0.09).coords]
                print("Walkpath", json.dumps([row["id"], path], separators=(",", ":")))
