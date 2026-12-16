"""Render a self-contained street audit from the exact grid and tile checksums."""
import argparse
from pathlib import Path

import shapely as geo

from regional_world import digest, encoded, read, require
from regional_street_plan import parts
from world_grid import tile_id


def detail(tile):
    left, _, _, top = tile["bounds"]

    def local(p):
        return [round((p[0]-left)*10), round((top-p[1])*10)]

    def paths(key):
        shape = geo.geometry.shape(tile[key]).simplify(.15)
        return [[list(map(local,ring.coords)) for ring in [p.exterior,*p.interiors]]
                for p in parts(shape,"Polygon")]

    axes = [[r["axis"],r["direction"],list(map(local,r["pts"]))] for r in tile["axes"]]
    nodes = [[r["id"],r["tags"].get("highway","sign"),local(r["xy"])] for r in tile["nodes"]]
    lines = geo.MultiLineString(tile["curbCandidates"])
    curbs = [list(map(local,g.coords)) for g in parts(geo.line_merge(lines).simplify(.15),"LineString")]
    return {"road":paths("road"),"walk":paths("sidewalk"),"curbs":curbs,"axes":axes,"nodes":nodes}


def render(folder, target):
    manifest = read(folder/"streets.json")
    require(manifest["targetHash"] == digest(encoded(target)), "Wrong target")
    new = {tile_id(*cell) for batch in target["freshBatches"] for cell in batch}
    cells = {tile_id(*c):c for c in target["indices"]}
    items = []
    for t in manifest["tiles"]:
        sid = t["id"]
        path = folder/(sid+".json")
        require(digest(path.read_bytes()) == t["sha256"], "Invalid source tile")
        items.append({**t, "cell":cells[sid], "fresh":sid in new, **detail(read(path))})
    require({r["id"] for r in items} == cells.keys(), "Missing sectors")
    data = encoded({"items":items,"totals":manifest["totals"]}).decode().replace("<","\\u003c")
    template = Path(__file__).with_name("regional_street_plan_report.html").read_text(encoding="utf-8")
    (folder/"streets.html").write_text(template.replace("/*DATA*/",data),encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--folder",type=Path,required=True)
    parser.add_argument("--target",type=Path,required=True)
    args = parser.parse_args()
    manifest = read(args.folder/"streets.json")
    render(args.folder,read(args.target)["targets"][manifest["target"]])
