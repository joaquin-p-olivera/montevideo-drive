"""Distinguish unmapped footways from sidewalk area clipped by block polygons."""
import json
from time import sleep

import numpy as np
import shapely as sh
from shapely.geometry import shape, box
from shapely.affinity import translate

from shapely.ops import unary_union

import config
from fetch_wfs import fetch_layer
from buceo_park_walks import OUTPUT, exported_triangles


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
    road, slabs = exported_triangles()
    patch = json.loads(OUTPUT.read_text())
    xy = np.array(patch["xy"]).reshape(-1, 2) / 100
    extra = sh.union_all(sh.polygons(xy[np.array(patch["indices"]).reshape(-1, 3)]))
    for layer in (slabs, road):
        faces = sh.polygons(layer.astype(float))
        # Check the shipped, rounded patch against the original triangles.
        overlap = sh.area(sh.intersection(faces[sh.intersects(faces, extra)], extra)).sum()
        print("Overlapping square metres", overlap)
        if overlap > 0.05:
            raise ValueError("Check paving against updated road or sidewalk coverage")
    for name, x, y in [("Pereyra", -266, -95), ("Rambla", -65, -62),
                       ("Split", -311, -303), ("Batlle", -410, 15), ("Rivera", -109, 187)]:
        cx, cy = origin[0] + x, origin[1] + y
        window = box(cx - 40, cy - 40, cx + 40, cy + 40)
        local = box(x - 40, y - 40, x + 40, y + 40)
        def clipped(layer):
            inside = np.all(layer.min(1) < [x+40, y+40], axis=1) & np.all(layer.max(1) > [x-40, y-40], axis=1)
            polygons = sh.polygons(layer[inside].astype(float))
            return sh.union_all(polygons[sh.area(polygons) > 1e-6]).intersection(local)
        lines = translate(paths.intersection(window), -origin[0], -origin[1])
        print(name, "80m square: WFS m2, retained m2, exported m2, pedestrian axes m, on road m, extra m2",
              round(walks.intersection(window).area), round(kept.intersection(window).area),
              round(clipped(slabs).area), round(lines.length),
              round(lines.intersection(clipped(road)).length), round(extra.intersection(local).area))
