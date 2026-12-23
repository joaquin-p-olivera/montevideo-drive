"""Build an inspection-only road evidence overlay for a revision-pinned street plan."""
import argparse
from collections import Counter, defaultdict
from functools import lru_cache
import json
import logging
import math
from pathlib import Path
import tempfile

import numpy as np
import shapely as geo

import config
from regional_road_paint import Ortho, cloud_ortho, longitudinal, scan
from regional_world import digest, encoded, index_of, read, require
from world_grid import GRID, tile_at, tile_bounds, tile_id

REF = Path(__file__).parent/"reference"


def checked(path, kind):
    doc = read(path)
    require(doc["kind"] == kind and doc["schemaVersion"] == 1 and
            digest(encoded({k: v for k, v in doc.items() if k != "revision"})) == doc["revision"],
            f"Invalid {kind} revision")
    return doc


def owner(xy):
    return tile_id(*tile_at(*xy))


def network(world, revision, cells, sources):
    routes = defaultdict(list)
    if not world:
        require(not revision, "Missing world")
        return routes
    catalog = checked(world/"world.json", "regional-world")
    require(catalog["revision"] == revision and catalog["grid"] == GRID, "Wrong world or grid")
    entry = catalog["pedestrianNetwork"]
    require(entry["path"] == f'metadata/{entry["sha256"]}.json', "Unexpected network path")
    raw = (world/entry["path"]).read_bytes()
    require(digest(raw) == entry["sha256"] and len(raw) == entry["bytes"], "Damaged pedestrian network")
    graph = json.loads(raw)
    require(graph["kind"] == "regional-pedestrian-network" and graph["schemaVersion"] == 1,
            "Incompatible pedestrian network")
    sources.update(worldRevision=revision, networkHash=entry["sha256"],
                   worldOnly=sorted({t["id"] for t in catalog["tiles"]}-cells))
    for edge in graph["crossings"]:
        routes[owner(edge["worldXY"])].append(edge)
    sources["outsidePlanCrossings"] = sum(len(rows) for sid, rows in routes.items() if sid not in cells)
    return routes


def street_features(path, sources):
    """Use derived detections only. Never persist image URLs or camera coordinates."""
    result = defaultdict(list)
    west, south, east, north = config.BBOX
    source = REF/"signal_evidence.json"
    sources["signalEvidence"] = digest(source.read_bytes())
    for item in read(source)["points"]:
        if item["src"] == "mly":
            xy = [(west+east)/2 + item["x"], (south+north)/2 + item["y"]]
            result[owner(xy)].append(dict(id=str(item["id"]), kind="traffic_signals", worldXY=xy))
    if path:
        from pyproj import Transformer
        project = Transformer.from_crs(4326, GRID["crs"], always_xy=True)
        sources["signEvidence"] = digest(path.read_bytes())
        seen = set()
        for item in read(path):
            key = str(item["id"])
            require(key.isdecimal() and key not in seen, "Duplicate or invalid sign feature")
            seen.add(key)
            xy = list(project.transform(item["lon"], item["lat"], errcheck=True))
            value = item["value"] or "unknown"
            kind = {"stop": "stop", "yield": "give_way", "give-way": "give_way"}.get(
                value.split("--")[1] if "--" in value else "", "traffic_sign")
            result[owner(xy)].append(dict(id=key, kind=kind, value=value, worldXY=xy,
                                          lastSeen=item.get("last_seen_at")))
    return result


def zebra_sites():
    sites = defaultdict(list)
    for x, y, dx, dy, length, _ in read(REF/"crosswalks.json")["zebras"]:
        sites[owner([x, y])].append(([x, y], [dx, dy], length))
    return sites


def axis_normal(axes, xy):
    """Decline ambiguous headings at intersections instead of picking the first street."""
    point = geo.Point(xy)
    choices = []
    for edge in axes:
        line = geo.LineString(edge["pts"])
        distance = line.distance(point)
        if distance > 6:
            continue
        along = line.project(point)
        a, b = (line.interpolate(t) for t in (max(0, along-3), along+3))
        if a.distance(b) >= 1:
            choices.append((distance, edge["axis"], np.array([a.y-b.y, b.x-a.x])/a.distance(b)))
    if not choices:
        return None
    d, _, normal = min(choices, key=lambda entry: entry[:2])
    if any(abs(n @ normal) < .94 for dist, _, n in choices if dist <= d+1.5):
        return None
    return normal


def classify(probe, kind):
    """Keep transverse paint distinct from right of way and legal stop requirements."""
    if probe["status"] != "sampled":
        return probe["status"]
    if probe.get("zebraCandidate") and kind == "crossing":
        return "zebra-candidate"
    white = [geo.LineString(l["pathXY"]) for l in probe["lines"] if l["color"] == "white"]
    if kind == "crossing" and any(2 <= a.distance(b) <= 5 for i, a in enumerate(white) for b in white[:i]):
        return "paired-lines-candidate"
    if kind in ("stop", "traffic_signals") and white:
        return "stop-line-candidate"
    return "transverse-candidate" if probe["lines"] else "inconclusive"


def observe(image, road, xy, axis, half, kind):
    if image is None:
        return dict(result="no-image")
    if axis is None:
        return dict(result="ambiguous-axis")
    if not road.covers(geo.Point(xy)):
        return dict(result="road-mismatch")
    probe = scan(image, road, xy, axis, half)
    result = classify(probe, kind)
    if result in ("zebra-candidate", "paired-lines-candidate", "stop-line-candidate"):
        # An apparent marking can be a parked vehicle or a sampling artifact.
        # Measure sensitivity to small errors in the estimated street heading.
        votes = 1
        for angle in (-3, 3):
            c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
            rotated = np.array([[c, -s], [s, c]]) @ axis
            votes += classify(scan(image, road, xy, rotated, half), kind) == result
        probe.update(headingVotes=votes)
        if votes == 1:
            probe["unstableCandidate"] = result
            result = "unstable"
    return dict(probe, result=result)


def survey(tile, neighbors, image, edges, features, zebras, lanes):
    nearby = [n for t in neighbors for n in t["nodes"]]
    axes = [a for t in neighbors for a in t["axes"]]
    road = None
    if image:
        road = geo.union_all([geo.geometry.shape(t["road"]) for t in neighbors])
        geo.prepare(road)
    routes, sites, markings = [], [], []
    for edge in edges:
        center = edge["worldXY"]
        a, b = np.asarray(edge["pathXY"])
        points = [n for n in nearby if math.dist(n["xy"], center) <= 4 and
                  (n["tags"].get("highway") == "crossing" or "crossing" in n["tags"])]
        probe = observe(image, road, center, b-a, math.dist(a, b)/2, "crossing")
        conflict = any(n["tags"].get("crossing") == "unmarked" for n in points) and (
            probe["result"] in ("zebra-candidate", "paired-lines-candidate"))
        routes.append(dict(edgeId=edge["id"], worldXY=center, basis=edge["basis"], paint=probe,
                           nearbyOSM=sorted(n["id"] for n in points), markingConflict=conflict))
    for node in tile["nodes"]:
        tags, xy = node["tags"], node["xy"]
        kind = tags.get("highway", "traffic_sign")
        site = dict(osmId=node["id"], kind=kind, worldXY=xy, tags=tags, date=node["date"])
        if kind in ("stop", "traffic_signals", "crossing"):
            site["paint"] = observe(image, road, xy, axis_normal(axes, xy) if image else None, 7, kind)
        sites.append(site)
    features = [dict(f) for f in features]
    for feature in features:
        # A nearby detection is supporting context, not a pole location or facing.
        feature["nearbyOSM"] = sorted(n["id"] for n in nearby
            if n["tags"].get("highway") == feature["kind"] and math.dist(feature["worldXY"], n["xy"]) <= 12)
    for xy, axis, length in zebras:
        markings.append(dict(worldXY=xy, paint=observe(image, road, xy, axis, length/2, "crossing")))
    sections = []
    if image:
        interior = road.buffer(-.5)
        geo.prepare(interior)
    for part, entry in enumerate(tile["axes"]):
        axis = entry["axis"]
        lane = lanes[axis] if lanes is not None else dict(lanes=None, status="no-snapshot")
        lines = longitudinal(image, interior, geo.LineString(entry["pts"])) if image else []
        sections.append(dict(axis=axis, part=part, direction=entry["direction"], laneEvidence=lane,
                             longitudinalCandidates=lines))
    result = dict(id=tile["id"], image=image.source if image else None, axes=sections, controls=sites,
                  mapillary=features, reviewedZebras=markings, crossings=routes)
    if image:
        from regional_road_corridor_scan import measure
        result["corridor"] = measure(tile, neighbors, image, edges, road, interior)
    return result


def metrics(tile):
    axes = tile["axes"]
    summary = Counter(sectors=1, sectorsWithImage=int(bool(tile["image"])), axisParts=len(axes),
        knownDirectionParts=sum(a["direction"] != "unknown" for a in axes),
        knownLaneParts=sum(a["laneEvidence"]["lanes"] is not None for a in axes),
        longitudinalCandidates=sum(len(a["longitudinalCandidates"]) for a in axes),
        osmNodes=len(tile["controls"]), mapillaryFeatures=len(tile["mapillary"]),
        nearbyMatches=sum(bool(m["nearbyOSM"]) for m in tile["mapillary"]),
        networkCrossings=len(tile["crossings"]))
    for key in ("controls", "reviewedZebras", "crossings"):
        summary.update(key+"/"+item["paint"]["result"] for item in tile[key] if "paint" in item)
    return summary


def images(cells, clouds, buceo, sources):
    remaining = set(cells)
    for path in sorted(clouds):
        image = cloud_ortho(path)
        sources.setdefault("clouds", []).append(image.source)
        extent = geo.box(*image.bounds)
        for sid in sorted(remaining):
            # A coastal tile can contain returns on only part of its land area.
            # Use the sector key for individual area clouds and the footprint
            # for merged urban contexts. Empty pixels remain unobserved.
            core = geo.box(*tile_bounds(*index_of(sid)))
            if extent.covers(core) or (path.parent.name == sid and extent.intersects(core)):
                remaining.remove(sid)
                yield sid, image
    if buceo:
        from PIL import Image
        path = config.WEB_ASSETS_DIR/"ortho.jpg"
        sources["buceo"] = digest(path.read_bytes())
        image = Ortho(config.BBOX, np.asarray(Image.open(path).convert("RGB")), sources["buceo"])
        for sid in sorted(remaining):
            if geo.box(*image.bounds).intersects(geo.box(*tile_bounds(*index_of(sid)))):
                remaining.remove(sid)
                yield sid, image
    for sid in sorted(remaining):
        yield sid, None


def run(streets, out, *, world=None, revision=None, clouds=(), buceo=False, lanes=None, signs=None):
    plan = checked(streets/"streets.json", "street-context-review")
    hashes = {t["id"]: t["sha256"] for t in plan["tiles"]}
    cells = set(hashes)
    require(plan["crs"] == GRID["crs"] and cells and len(cells) == len(plan["tiles"]), "Invalid street grid")
    sources = dict(streetRevision=plan["revision"], directionHash=plan["directionHash"],
                   reviewedZebras=digest((REF/"crosswalks.json").read_bytes()))
    routes = network(world, revision, cells, sources)
    features = street_features(signs, sources)
    zebras = zebra_sites()
    if lanes:
        snapshot = checked(lanes, "regional-lane-evidence")
        require(snapshot["directionHash"] == plan["directionHash"] and
                snapshot["osmHash"] == plan["directions"]["uy.osm.pbf"]["sha256"], "Lane source mismatch")
        sources["laneRevision"] = snapshot["revision"]
        lanes = snapshot["axes"]

    @lru_cache(maxsize=32)
    def load(sid):
        bounds = tile_bounds(*index_of(sid))
        path = streets/(sid+".json")
        require(digest(path.read_bytes()) == hashes[sid], f"Damaged street tile {sid}")
        tile = read(path)
        require(tile["id"] == sid and tile["bounds"] == bounds and
                all(owner(n["xy"]) == sid for n in tile["nodes"]), "Invalid street tile frame")
        return tile

    require(not out.exists(), "Choose a new output directory")
    total, records = Counter(), []
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        stage = Path(tmp)/"survey"
        stage.mkdir()
        for sid, image in images(cells, clouds, buceo, sources):
            x, y = index_of(sid)
            neighbors = [load(tile_id(i, j)) for i in range(x-1, x+2) for j in range(y-1, y+2)
                         if tile_id(i, j) in cells]
            result = survey(load(sid), neighbors, image, routes[sid], features[sid], zebras[sid], lanes)
            body = encoded(result)
            (stage/(sid+".json")).write_bytes(body)
            records.append(dict(id=sid, sha256=digest(body)))
            total.update(metrics(result))
        report = dict(kind="regional-road-survey", schemaVersion=1, crs=plan["crs"], inspectionOnly=True,
                      attribution=[plan["attribution"], "Mapillary contributors, CC BY-SA 4.0"],
                      sources=sources, totals=total, tiles=sorted(records, key=lambda t: t["id"]))
        report["revision"] = digest(encoded(report))
        (stage/"survey.json").write_bytes(encoded(report))
        stage.rename(out)
    logging.info("Survey %s: %s", report["revision"], dict(total))
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("streets", "out", "world", "lanes", "signs"):
        parser.add_argument("--"+key, type=Path, required=key in ("streets", "out"))
    parser.add_argument("--cloud", dest="clouds", action="append", type=Path, default=[])
    parser.add_argument("--buceo", action="store_true")
    parser.add_argument("--revision")
    run(**vars(parser.parse_args()))


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
