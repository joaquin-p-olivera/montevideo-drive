"""Parking spots along curbs for the Buceo demo: points on the road side of sidewalk edges, every ~6 m.

Excludes spots near intersections (within 12 m of a street-centerline crossing) and along the Rambla.
Output: data/work/parking_spots.csv (local meters: x east, y north, z up; heading in degrees from east).
"""
import csv
import json
import logging

import geopandas as gpd
import numpy as np
from scipy import ndimage
from shapely.geometry import LineString, Point, box
from shapely.ops import unary_union

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("parking")

import config  # noqa: E402

D = str(config.WFS_DIR)
OUT = str(config.WORK_DIR / "parking_spots.csv")
CRS = config.CRS
SPACING = 6.0
OFFSET = 1.3      # meters from curb into the road (car center)
CORNER_CLEAR = 12.0


def layer(name, bbox):
    return gpd.read_file(f"{D}/{name}.geojson").set_crs(CRS, allow_override=True).clip(box(*bbox))


def sample_dtm(dtm, bbox, cell, x, y):
    c = (x - bbox[0]) / cell - 0.5
    r = (bbox[3] - y) / cell - 0.5
    return float(ndimage.map_coordinates(dtm, [[r], [c]], order=1, mode="nearest")[0])


def main():
    scene = json.load(open(f"{config.WORK_DIR}/scene.json"))
    bbox, origin, cell = scene["bbox_epsg5382"], scene["origin_epsg5382"], scene["cell"]
    dtm = np.load(f"{config.WORK_DIR}/dtm.npy")  # local z (relative to origin)
    vias = layer("cb_v_sig_vias", bbox)
    rambla = unary_union(vias[vias["nom_calle"].str.contains("RBLA")].geometry).buffer(25) if len(vias) else None
    streets = vias[~vias["nom_calle"].str.contains("RBLA")]
    lines = list(streets.geometry)
    crossings = []
    for i in range(len(lines)):
        for j in range(i + 1, len(lines)):
            inter = lines[i].intersection(lines[j])
            for g in getattr(inter, "geoms", [inter]):
                if g.geom_type == "Point":
                    crossings.append(g)
    corners = unary_union([p.buffer(CORNER_CLEAR) for p in crossings]) if crossings else None
    walks = unary_union(layer("cb_v_sig_aceras", bbox).geometry)
    road_zone = unary_union([g.buffer(9) for g in lines])
    spots = []
    for poly in getattr(walks, "geoms", [walks]):
        ring = LineString(poly.exterior.coords)
        n = int(ring.length // SPACING)
        for k in range(n):
            p = ring.interpolate(k * SPACING + SPACING / 2)
            q = ring.interpolate(min(k * SPACING + SPACING / 2 + 0.5, ring.length))
            t = np.array([q.x - p.x, q.y - p.y]); t /= (np.linalg.norm(t) + 1e-9)
            for side in (1, -1):
                nrm = side * np.array([-t[1], t[0]])
                c = Point(p.x + nrm[0] * OFFSET, p.y + nrm[1] * OFFSET)
                if poly.contains(c) or not road_zone.contains(c):
                    continue
                if (corners is not None and corners.contains(c)) or (rambla is not None and rambla.contains(c)):
                    continue
                z = sample_dtm(dtm, bbox, cell, c.x, c.y)
                spots.append((c.x - origin[0], c.y - origin[1], z, float(np.degrees(np.arctan2(t[1], t[0])))))
                break
    with open(OUT, "w", newline="") as fh:
        w = csv.writer(fh)
        # keep only spots fully on the carriageway and clear of buildings (verify.py found ~11% on grass or walls)
        road = gpd.read_file(config.WORK_DIR / "road.geojson").geometry.union_all().buffer(-0.9)
        bld = gpd.read_file(config.WORK_DIR / "footprints.gpkg").geometry.union_all()
        before = len(spots)
        spots = [sp for sp in spots if road.contains(Point(sp[0] + origin[0], sp[1] + origin[1]))
                 and not bld.contains(Point(sp[0] + origin[0], sp[1] + origin[1]))]
        log.info("Parking spots on road: %d of %d", len(spots), before)
        w.writerow(["X_east_m", "Y_north_m", "Z_up_m", "Heading_deg"])
        for s in spots:
            w.writerow([round(v, 2) for v in s])
    log.info("Parking spots: %d (crossings excluded: %d)", len(spots), len(crossings))


if __name__ == "__main__":
    main()
