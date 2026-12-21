"""Export planning data and a self-contained, network-free sector explorer."""
import csv
from pathlib import Path

from pyproj import Transformer

from regional_world import GRID, digest, encoded


def feature(transform, tile):
    west, south, east, north = tile["bounds"]
    ring = [(west,south), (east,south), (east,north), (west,north), (west,south)]
    coords = [[round(c, 8) for c in transform(x,y)] for x,y in ring]
    props = dict(sector=tile["id"], status=tile["status"], landM2=tile["areaM2"],
                 urbanM2=tile["zonesM2"].get("urban",0), lidar=tile["lidar"], edgeSteps=tile["edgeSteps"],
                 surveyJob=tile.get("surveyJob"), neighborhoods=",".join(sorted(tile["neighborhoodsM2"])))
    return dict(type="Feature", id=tile["id"], geometry=dict(type="Polygon", coordinates=[coords]), properties=props)


def export(folder, plan):
    (folder/"plan.json").write_bytes(encoded(plan))
    transform = Transformer.from_crs(GRID["crs"], "EPSG:4326", always_xy=True).transform
    collection = dict(type="FeatureCollection", features=[feature(transform,t) for t in plan["tiles"]])
    (folder/"sectors.geojson").write_bytes(encoded(collection))
    with (folder/"neighborhoods.csv").open("w", encoding="utf8", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["code","name","sectors","certified","pending","areaM2","certifiedM2"])
        for code,row in sorted(plan["neighborhoods"].items(), key=lambda pair:int(pair[0])):
            writer.writerow([code]+[row[k] for k in ("name","sectors","certified","pending","areaM2","certifiedM2")])
    template = Path(__file__).with_name("regional_territory_report.html").read_text(encoding="utf8")
    body = encoded(plan).decode().replace("<", r"\u003c")
    (folder/"index.html").write_text(template.replace("PLAN_DATA", body), encoding="utf8")
    files = {p.name:digest(p.read_bytes()) for p in sorted(folder.iterdir())}
    (folder/"checksums.json").write_bytes(encoded(files))
