"""Check that the generated map matches its sources (LiDAR + municipal layers).

Writes data/work/verify_report.json and data/work/verify_overlay.png (model outlines over the orthophoto).
Checks:
- buildings: every footprint has a model; model height vs LiDAR roof height (p95 of building points)
- roads / sidewalks: rasterized model surfaces vs the municipal layers (IoU), street centerlines on the road
- props: municipal trees / lamps exported, nothing inside a building footprint, parked cars on the road
"""
import json
import logging

import geopandas as gpd
import laspy
import numpy as np
from PIL import Image, ImageDraw
from rasterio import features
from rasterio.transform import from_origin
from shapely.geometry import LineString, Point, Polygon, box, shape
from shapely.ops import unary_union

import config

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("verify")

W = config.WORK_DIR
HEIGHT_TOL_M = 3.0


def load_layer(name):
    gdf = gpd.read_file(config.WFS_DIR / f"{name}.geojson").set_crs(config.CRS, allow_override=True)
    return gdf.clip(box(*config.BBOX))


def to_world(xy, origin):
    return xy + np.array(origin[:2])


def model_buildings(origin):
    lod = json.loads((W / "buildings_lod22.json").read_text())
    out = []
    for b in lod["buildings"]:
        v = np.array(b["v"])
        f = np.array(b["f"])
        m = np.array(b["m"])
        roofs = [Polygon(to_world(v[t][:, :2], origin)) for t in f[m == 1]]
        out.append({"id": b["id"], "top": float(v[:, 2].max()) + origin[2], "ground": b["ground"] + origin[2],
                    "outline": unary_union([r.buffer(0.05) for r in roofs if r.area > 0.01]) if roofs else None})
    return out


def lidar_building_points():
    las = laspy.read(W / "demo.laz")
    keep = np.asarray(las.classification) == 6
    return np.column_stack([np.asarray(las.x)[keep], np.asarray(las.y)[keep], np.asarray(las.z)[keep]])


def check_buildings(origin, report):
    fps = gpd.read_file(W / "footprints.gpkg")
    models = model_buildings(origin)
    pts = lidar_building_points()
    from scipy.spatial import cKDTree
    tree = cKDTree(pts[:, :2])
    centroids = [m["outline"].representative_point() if m["outline"] is not None else None for m in models]
    missing, height_bad, rows = 0, [], []
    model_index = gpd.GeoDataFrame({"i": range(len(models))}, geometry=[c if c is not None else Point(0, 0) for c in centroids],
                                   crs=config.CRS)
    for _, fp in fps.iterrows():
        poly = fp.geometry
        hits = model_index.iloc[model_index.sindex.query(poly, predicate="contains")]
        if hits.empty:
            missing += 1
            continue
        m = models[int(hits.iloc[0]["i"])]
        c = poly.centroid
        idx = tree.query_ball_point([c.x, c.y], r=max(np.sqrt(poly.area), 3))
        inside = [k for k in idx if poly.contains(Point(pts[k, 0], pts[k, 1]))] if idx else []
        if len(inside) < 10:
            continue
        lidar_top = float(np.percentile(pts[inside, 2], 97))
        diff = m["top"] - lidar_top
        rows.append(diff)
        if abs(diff) > HEIGHT_TOL_M:
            height_bad.append({"padron": fp.get("padron"), "x": round(c.x, 1), "y": round(c.y, 1),
                               "model_top": round(m["top"], 1), "lidar_p97": round(lidar_top, 1)})
    rows = np.array(rows)
    report["buildings"] = {
        "footprints": len(fps), "models": len(models), "footprints_without_model": missing,
        "height_checked": int(len(rows)), "height_median_abs_err_m": round(float(np.median(np.abs(rows))), 2) if len(rows) else None,
        "height_p90_abs_err_m": round(float(np.percentile(np.abs(rows), 90)), 2) if len(rows) else None,
        f"height_off_more_than_{HEIGHT_TOL_M:.0f}m": len(height_bad), "worst": sorted(height_bad, key=lambda r: -abs(r["model_top"] - r["lidar_p97"]))[:10],
    }
    return models


def raster(geoms, shape_, transform):
    geoms = [g for g in geoms if g is not None and not g.is_empty]
    if not geoms:
        return np.zeros(shape_, bool)
    return features.rasterize(((g, 1) for g in geoms), out_shape=shape_, transform=transform, fill=0, dtype=np.uint8).astype(bool)


def mesh_polys(v, t, origin):
    return [Polygon(to_world(v[tri][:, :2], origin)) for tri in t]


def iou(a, b):
    return float((a & b).sum() / max((a | b).sum(), 1))


def check_streets(origin, report):
    s = np.load(W / "street_meshes.npz")
    cell = 0.5
    x0, y0, x1, y1 = config.BBOX
    shape_ = (int((y1 - y0) / cell), int((x1 - x0) / cell))
    tr = from_origin(x0, y1, cell, cell)
    road_model = raster(mesh_polys(s["road_v"], s["road_t"], origin), shape_, tr)
    walk_model = raster(mesh_polys(s["sidewalk_v"], s["sidewalk_t"], origin), shape_, tr)
    aceras = load_layer("cb_v_sig_aceras")
    rambla = load_layer("cb_AceraRambla")
    walk_src = raster(list(aceras.geometry) + list(rambla.geometry), shape_, tr)
    vias = load_layer("cb_v_sig_vias")
    road_poly = gpd.read_file(W / "road.geojson").geometry.union_all()
    on_road = sum(g.intersection(road_poly).length for g in vias.geometry)
    total = sum(g.length for g in vias.geometry)
    report["streets"] = {
        "sidewalk_iou_vs_aceras": round(iou(walk_model, walk_src), 3),
        "sidewalk_model_area_m2": int(walk_model.sum() * cell * cell), "aceras_area_m2": int(walk_src.sum() * cell * cell),
        "road_area_m2": int(road_model.sum() * cell * cell),
        "road_over_sidewalk_m2": int((road_model & walk_src).sum() * cell * cell),
        "centerline_on_road_pct": round(100 * on_road / max(total, 1), 1),
    }
    return road_poly


def check_props(origin, models, road_poly, report):
    refined = W / "instances_refined.json"
    items = json.loads((refined if refined.exists() else W / "instances.json").read_text())
    bld = unary_union([m["outline"] for m in models if m["outline"] is not None]).buffer(-0.5)
    def world(it):
        return Point(it["x"] + origin[0], it["y"] + origin[1])
    inner_road = road_poly.buffer(-0.3)
    trees = [i for i in items if i["type"] == "tree"]
    lamps = [i for i in items if i["type"] == "lamp"]
    src_trees = load_layer("ssmm_v_sig_arboles")
    src_lamps = load_layer("ssmm_v_utap_luminaria")
    in_bld = {k: sum(1 for i in v if bld.contains(world(i))) for k, v in {"trees": trees, "lamps": lamps}.items()}
    cars = []
    with open(W / "parking_spots.csv") as fh:
        next(fh)
        for line in fh:
            x, y, *_ = map(float, line.split(","))
            cars.append(Point(x + origin[0], y + origin[1]))
    report["props"] = {
        "municipal_trees_in_area": len(src_trees), "municipal_trees_exported": sum(1 for t in trees if t.get("source") == "municipal"),
        "lidar_trees_exported": sum(1 for t in trees if t.get("source") != "municipal"),
        "lamps_in_area": len(src_lamps), "lamps_exported": len(lamps),
        "inside_buildings": in_bld,
        "parking_spots": len(cars), "parking_spots_off_road": sum(1 for p in cars if not road_poly.contains(p)),
        "parking_spots_in_buildings": sum(1 for p in cars if bld.contains(p)),
        "tree_trunks_on_roadway": sum(1 for t in trees if inner_road.contains(world(t))),
        "lamps_on_roadway": sum(1 for t in lamps if inner_road.contains(world(t))),
        "bus_stops_on_roadway": sum(1 for t in items if t["type"] == "bus_stop" and inner_road.contains(world(t))),
    }
    # traffic runs on the paved street: share of network length inside the road polygon, and the painted lines kept
    details = json.loads((W / "street_details.json").read_text())
    net = [LineString([(x + origin[0], y + origin[1]) for x, y in r["pts"]]) for r in details["network"]]
    report["traffic"] = {
        "network_on_road_pct": round(100 * sum(l.intersection(road_poly).length for l in net) / max(sum(l.length for l in net), 1), 1),
        "traffic_lights": len(details["lights"]),
        "markings_white": sum(1 for m in details["markings"] if m["color"] == "white"),
        "markings_yellow": sum(1 for m in details["markings"] if m["color"] == "yellow"),
    }


def overlay(origin, models, report):
    img = Image.open(W / "ortho.png").convert("RGB")
    sx = img.width / (config.BBOX[2] - config.BBOX[0])
    sy = img.height / (config.BBOX[3] - config.BBOX[1])
    def px(x, y):
        return ((x - config.BBOX[0]) * sx, (config.BBOX[3] - y) * sy)
    d = ImageDraw.Draw(img)
    road = gpd.read_file(W / "road.geojson").geometry.union_all()
    for g in getattr(road, "geoms", [road]):
        if g.geom_type == "Polygon":
            d.line([px(*c) for c in g.exterior.coords], fill=(255, 220, 0), width=2)
    for m in models:
        o = m["outline"]
        for g in getattr(o, "geoms", [o]) if o is not None else []:
            if g.geom_type == "Polygon":
                d.line([px(*c) for c in g.exterior.coords], fill=(255, 40, 40), width=2)
    img.thumbnail((2400, 2400))
    img.save(W / "verify_overlay.png")


def main():
    scene = json.loads((W / "scene.json").read_text())
    origin = scene["origin_epsg5382"]
    report = {}
    models = check_buildings(origin, report)
    road_poly = check_streets(origin, report)
    check_props(origin, models, road_poly, report)
    overlay(origin, models, report)
    (W / "verify_report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False))
    log.info("report:\n%s", json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
