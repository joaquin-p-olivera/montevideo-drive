"""Prepare independent 2D street, walk, curb and signed-node layers for growth targets."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import logging
from pathlib import Path
import tempfile
import time
from urllib.request import urlopen

from pyproj import Transformer
import shapely as geo

import regional_wfs as wfs
from regional_world import GRID, digest, encoded, read, require
import world_grid as grid

LOG = logging.getLogger(__name__)
LAYERS = ("sidewalks","rambla_sidewalks","blocks","green")
PBF = "https://download.geofabrik.de/south-america/uruguay/uruguay-latest.osm.pbf"


def extent(cells):
    x,y = zip(*cells)
    west,south = grid.tile_bounds(min(x),min(y))[:2]
    east,north = grid.tile_bounds(max(x),max(y))[2:]
    return west-60,south-60,east+60,north+60


def fetch(folder, bounds):
    folder.mkdir(parents=True, exist_ok=False)
    def one(name):
        url = wfs.url_for(*wfs.LAYERS[name], bounds, 0).replace("count="+str(wfs.PAGE_SIZE), "count=50000")
        for attempt in range(3):
            try:
                with urlopen(url, timeout=120) as source:
                    body = source.read()
                break
            except OSError:
                if attempt == 2:
                    raise
                time.sleep(2**attempt)
        (folder/(name+".json")).write_bytes(body)
        return {"url":url, "sha256":digest(body), "retrieved":datetime.now(timezone.utc).isoformat()}
    with ThreadPoolExecutor(3) as pool:
        layers = dict(zip(LAYERS, pool.map(one,LAYERS)))
    (folder/"sources.json").write_bytes(encoded({"bounds":bounds, "layers":layers}))


def surface_index(folder, bounds):
    meta = read(folder/"sources.json")
    require(list(bounds) == meta["bounds"], "Surface extract belongs to a different extent")
    indexes = {}
    for key in LAYERS:
        path = folder/(key+".json")
        require(digest(path.read_bytes()) == meta["layers"][key]["sha256"], "Damaged surface input")
        layer = read(path)
        wfs.lc.check_response_crs(layer)
        rows = layer["features"]
        require(len(rows) == int(layer["numberMatched"]) == int(layer["numberReturned"])
                == len({r["id"] for r in rows}), "Incomplete surface extract")
        polygons = [geo.make_valid(geo.geometry.shape(f["geometry"])) for f in rows if f.get("geometry")]
        indexes[key] = geo.STRtree(polygons)
    return meta, indexes


def signals(path, cells):
    import osmium
    transform = Transformer.from_crs(4326, GRID["crs"], always_xy=True)
    data = osmium.FileProcessor(str(path), osmium.osm.NODE).with_filter(
        osmium.filter.KeyFilter("traffic_sign","highway","crossing"))
    result = {}
    for n in data:
        kind = n.tags.get("highway")
        if kind not in {"stop","give_way","traffic_signals","crossing"} and "traffic_sign" not in n.tags:
            continue
        xy = transform.transform(n.lon, n.lat)
        owner = grid.tile_at(*xy)
        if owner in cells:
            tags = {k:v for k,v in n.tags if k.split(":")[0] in
                    {"traffic_sign","highway","crossing","direction","traffic_signals","stop"}}
            result.setdefault(owner, []).append({"id":n.id, "xy":xy, "tags":tags,
                                                 "date":n.timestamp.date().isoformat()})
    return result


def sign_snapshot(path, cells):
    import osmium
    with osmium.io.Reader(str(path)) as reader:
        stamp = reader.header().get("osmosis_replication_timestamp")
    doc = {"crs":GRID["crs"], "source":PBF, "sha256":digest(path.read_bytes()),
           "snapshot":stamp, "attribution":"© OpenStreetMap contributors, ODbL https://www.openstreetmap.org/copyright",
           "cells":sorted(cells), "nodes":[p for ps in signals(path,cells).values() for p in ps]}
    doc["revision"] = digest(encoded(doc))
    return doc


def sign_index(doc, cells):
    require(doc["crs"] == GRID["crs"] and {tuple(c) for c in doc["cells"]} == cells
            and doc["revision"] == digest(encoded({k:v for k,v in doc.items() if k != "revision"})),
            "Wrong sign snapshot or target")
    result, seen = {}, set()
    for row in doc["nodes"]:
        cell = grid.tile_at(*row["xy"])
        require(cell in cells and row["id"] not in seen, "Invalid signed node")
        seen.add(row["id"])
        result.setdefault(cell,[]).append(row)
    return result


def parts(shape, kind):
    if shape.is_empty:
        return
    if shape.geom_type == kind:
        yield shape
    elif hasattr(shape, "geoms"):
        for g in shape.geoms:
            yield from parts(g, kind)


def nearby(tree, window):
    ids = sorted(tree.query(window, predicate="intersects").tolist())
    return [tree.geometries[i] for i in ids]


def union(polys):
    result = geo.union_all([p for shape in polys for p in parts(shape, "Polygon")])
    return geo.Polygon() if result.is_empty else result


def surfaces(trees, axes, core):
    # Form the shared edge BEFORE sector clipping so the tile boundary
    # cannot become an invented curb. No collision or sink padding is visible.
    window = core.buffer(60, cap_style="square", join_style="mitre")
    layers = {k:nearby(tree, window) for k,tree in trees.items()}
    blocks = union(layers["blocks"])
    walks = union(layers["sidewalks"]+layers["rambla_sidewalks"]).difference(blocks)
    green = union(layers["green"])
    lines = geo.union_all(axes)
    paved = lines.buffer(9).difference(geo.union_all([blocks, walks, green]))
    inner = lines.buffer(3.5).difference(geo.union_all([blocks, walks]))
    road = paved.union(inner).difference(walks)
    road, walks = union([road]), union([walks])
    shared = walks.boundary.intersection(road.boundary)
    return road.intersection(core), walks.intersection(core), shared.intersection(core)


def owned_lines(shape, cell):
    for line in parts(shape, "LineString"):
        if line.length > .001 and grid.tile_at(*line.interpolate(.5,normalized=True).coords[0]) == cell:
            yield line


def build_tile(cell, trees, axis_tree, roads, nodes):
    bounds = grid.tile_bounds(*cell)
    core = geo.box(*bounds)
    visible, directions = [], []
    for i in sorted(axis_tree.query(core.buffer(60)).tolist()):
        row = roads[i]
        if row["reason"] == "outside-road-scope":
            continue
        axis = axis_tree.geometries[i]
        visible.append(axis)
        for part in owned_lines(axis.intersection(core), cell):
            pts = list(part.coords)
            if axis.project(geo.Point(pts[0])) > axis.project(geo.Point(pts[-1])):
                pts.reverse()
            directions.append({"axis":row["id"], "pts":pts, "direction":row["direction"]})
    road, walk, edge = surfaces(trees, visible, core)
    require(road.intersection(walk).area <= .001, "Road and sidewalk overlap")
    curbs = list(owned_lines(edge, cell))
    counts = {"axisParts":len(directions), "signedNodes":len(nodes), "roadM2":round(road.area,2),
              "walkM2":round(walk.area,2), "curbM":round(sum(g.length for g in curbs),2)}
    return {"id":grid.tile_id(*cell), "bounds":bounds, "axes":directions, "nodes":nodes,
            "sidewalk":geo.geometry.mapping(union([walk])), "road":geo.geometry.mapping(union([road])),
            "curbCandidates":[list(g.coords) for g in curbs], "metrics":counts}


def run(args):
    target = read(args.target)["targets"][args.name]
    cells = {tuple(x) for x in target["indices"]}
    require(len(cells) == len(target["indices"]) and cells, "Invalid growth target")
    source = read(args.directions)
    require(source["schemaVersion"] == 1 and source["crs"] == GRID["crs"], "Invalid direction source")
    bounds = extent(cells)
    if args.fetch:
        fetch(args.inputs, bounds)
    meta, trees = surface_index(args.inputs, bounds)
    roads = source["segments"]
    require(len({r["id"] for r in roads}) == len(roads) and
            all(r["direction"] in {"forward","reverse","both","unknown"} for r in roads), "Invalid axes")
    axis_tree = geo.STRtree([geo.LineString(r["pts"]) for r in roads])
    signs = sign_snapshot(args.pbf,cells) if args.pbf else read(args.signs)
    nodes = sign_index(signs,cells)
    report = {"kind":"street-context-review", "schemaVersion":1, "crs":GRID["crs"],
              "inspectionOnly":True, "target":args.name, "targetHash":digest(encoded(target)),
              "directionHash":digest(args.directions.read_bytes()), "directions":source["sources"],
              "surfaces":meta, "attribution":source["attribution"],
              "signals":{k:v for k,v in signs.items() if k not in ("nodes","cells")}, "tiles":[]}
    total = Counter()
    require(not args.out.exists(), "Use a new output directory")
    args.out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out.parent) as tmp:
        dest = Path(tmp)/"street"
        dest.mkdir()
        for cell in sorted(cells):
            tile = build_tile(cell, trees, axis_tree, roads, nodes.get(cell, []))
            body = encoded(tile)
            (dest/(tile["id"]+".json")).write_bytes(body)
            report["tiles"].append({"id":tile["id"], "sha256":digest(body), **tile["metrics"]})
            total.update(tile["metrics"])
        report["totals"] = {k:round(v,2) for k,v in total.items()}
        report["revision"] = digest(encoded(report))
        (dest/"streets.json").write_bytes(encoded(report))
        dest.rename(args.out)
    LOG.info("Planned %d cells, %s", len(cells), report["totals"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("directions","target","inputs","out"):
        parser.add_argument("--"+key,type=Path,required=True)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--pbf",type=Path)
    source.add_argument("--signs",type=Path)
    parser.add_argument("--name",default="growth-300")
    parser.add_argument("--fetch",action="store_true")
    logging.basicConfig(level=logging.INFO)
    run(parser.parse_args())
