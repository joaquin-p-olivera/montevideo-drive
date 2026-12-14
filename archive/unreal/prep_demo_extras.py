"""Tower slabs (from real LoD2.2 sections) and camera placements for the Buceo demo area."""
import json
import logging

import geopandas as gpd
import numpy as np
from shapely.geometry import box
from shapely.ops import unary_union

import prep_street as ps

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("demo-extras")
OUT = "/home/claude/gis/demo/out"


def rambla_camera(scene, origin, dtm, target):
    """Eye-level point on the rambla promenade, south part of the area, looking toward the towers."""
    bbox = scene["bbox_epsg5382"]
    walk = gpd.read_file("/home/claude/gis/demo/cb_AceraRambla.geojson").set_crs("EPSG:5382", allow_override=True).clip(box(*bbox))
    geom = unary_union(walk.geometry)
    best = None
    for frac in np.linspace(0.1, 0.9, 41):
        p = geom.boundary.interpolate(frac, normalized=True)
        rp = geom.buffer(-1.5)
        if rp.is_empty:
            break
        q = rp.boundary.interpolate(rp.boundary.project(p))
        ly = q.y - origin[1]
        score = -abs(ly + 230)  # prefer the southern stretch near the beach
        if best is None or score > best[0]:
            best = (score, q)
    q = best[1]
    r = int((bbox[3] - q.y) / scene["cell"]); c = int((q.x - bbox[0]) / scene["cell"])
    ground = float(dtm[np.clip(r, 0, dtm.shape[0] - 1), np.clip(c, 0, dtm.shape[1] - 1)])
    return {"name": "rambla", "loc": [q.x - origin[0], q.y - origin[1], ground + 0.15 + 1.7], "target": list(target)}


def main():
    scene = json.load(open(f"{OUT}/scene.json"))
    origin = np.array(scene["origin_epsg5382"])
    bbox = tuple(scene["bbox_epsg5382"])
    dtm = np.load(f"{OUT}/dtm.npy")
    lod = json.load(open(f"{OUT}/buildings_lod22.json"))

    towers = []
    for b in lod["buildings"]:
        if b["height"] >= ps.TOWER_MIN_H:
            v = np.array(b["v"])
            towers.append({"cx": float(v[:, 0].mean()), "cy": float(v[:, 1].mean()), "ground": b["ground"], "height": b["height"]})
    slabs = ps.tower_slabs(lod["buildings"])

    ps.GIS, ps.CELL = "/home/claude/gis/demo", scene["cell"]
    cams, corner = ps.street_cameras(bbox, origin, dtm, np.zeros_like(dtm, np.uint8), towers)
    tallest = max(towers, key=lambda t: t["height"])
    cams.append(rambla_camera(scene, origin, dtm, (tallest["cx"], tallest["cy"], tallest["ground"] + 35)))
    json.dump({"slabs": slabs, "cameras": cams, "towers": towers, "corner_local": corner}, open(f"{OUT}/extras.json", "w"))
    log.info("Towers %d, slabs %d, cameras %s", len(towers), len(slabs), [(c["name"], [round(v, 1) for v in c["loc"]]) for c in cams])


if __name__ == "__main__":
    main()
