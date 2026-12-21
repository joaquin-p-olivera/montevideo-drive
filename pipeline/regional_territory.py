"""Build a departmental sector inventory and a bounded queue of municipal surveys."""
import argparse
from collections import Counter, defaultdict, deque
from itertools import combinations
import logging
import math
import re
from pathlib import Path
import tempfile

import numpy as np
import shapely as geo
from shapely.geometry import shape

import regional_neighborhood_map as neighborhoods
import regional_territory_sources as sources
import world_grid as grid
from regional_campaign import seal
from regional_pbr_context import verify
from regional_world import GRID, index_of, read, require

WORLD = "adbebff25d0fee7f355c201e715eb4b65aad00ee0f268335e4aa42f32903a8ab"
INDEX = sources.ROOT/"front-index.json"
GROWTH = sources.ROOT.parent/"growth-300"
ZONES = ("urban", "suburban", "rural", "review", "conflict", "unclassified")
BLOCK = 16  # The regional survey CLI accepts at most 256 cells per window.


def baseline(index, revision):
    verify(index, "regional-front-index")
    require(index["worldRevision"] == revision and re.fullmatch("[0-9a-f]{64}", revision), "Wrong world revision")
    tiles, totals = {}, Counter()
    fields = ("buildings", "buildingsWithFronts", "fronts", "measuredTints", "missingPhotos")
    for entry in index["tiles"]:
        key = entry["id"]
        index_of(key)
        counts = {k:entry[k] for k in fields}
        require(key not in tiles and all(type(v) is int and v >= 0 for v in counts.values())
                and entry["buildings"] >= entry["buildingsWithFronts"]
                and entry["fronts"] == entry["measuredTints"]+entry["missingPhotos"],
                "Invalid sector statistics")
        tiles[key] = counts
        totals.update(counts)
    require(tiles and dict(totals) == index["totals"], "Front index totals disagree")
    if revision == WORLD:
        target = read(GROWTH/"target.json")["targets"]["growth-300"]
        require(tiles.keys() == {grid.tile_id(*cell) for cell in target["indices"]},
                "Coverage disagrees with growth-300")
    return tiles


def polygon(record):
    geom = shape(record)
    require(geom.geom_type in ("Polygon", "MultiPolygon") and geom.area > 0, "Invalid municipal polygon")
    if not geom.is_valid:
        # The current urban record contains one collapsed ring. Keep only areal components.
        repaired = geo.make_valid(geom)
        parts = [g for g in geo.get_parts(repaired) if g.area > 0]
        repaired = geo.union_all(parts)
        require(repaired.is_valid and abs(repaired.area-geom.area) < .01, "Review polygon repair")
        return repaired
    return geom


def boundaries(data):
    land = geo.union_all([polygon(g) for g in data["boundary"]])
    raw = {key: polygon(value) for key,value in sorted(data["zones"].items())}
    return land, raw


def areal(geom):
    if geom.is_empty:
        return geo.Polygon()
    if geom.geom_type in ("Polygon", "MultiPolygon"):
        return geom
    parts = [g for g in geo.get_parts(geom) if g.area > 0]
    return geo.union_all(parts) if parts else geo.Polygon()


def classify(land, raw):
    # Count contested land once, without deciding which category wins.
    overlap = areal(geo.union_all([a.intersection(b) for a,b in combinations(raw.values(), 2)]))
    zones = {k:g.difference(overlap).intersection(land) for k,g in raw.items()}
    zones["conflict"] = overlap.intersection(land)
    zones["unclassified"] = land.difference(geo.union_all(list(raw.values())))
    require(abs(sum(g.area for g in zones.values())-land.area) < .01, "Unbalanced land categories")
    return zones


def clip_areas(cells, geom):
    # Intersect each polygon separately. The overlay of the IM layers also contains
    # collapsed linework, which has no area and can confuse mixed-dimension overlays.
    parts = geo.get_parts(geo.get_parts(geom))
    pieces = parts[geo.area(parts) > 0]
    result = np.zeros(len(cells))
    if len(pieces):
        i,j = geo.STRtree(pieces).query(cells)
        np.add.at(result, i, geo.area(geo.intersection(cells[i], pieces[j])))
    return result


def block_clip(geom, bounds):
    # Avoid overlaying a citywide polygon on each small query rectangle.
    part = geo.clip_by_rect(geom, *bounds)
    return part if part.is_valid else geom.intersection(geo.box(*bounds))


def shares(layers, pos):
    values = {k:round(float(a[pos]), 6) for k,a in layers.items()}
    return {k:v for k,v in values.items() if v > 0}


def partition(land, zones, districts, raw):
    """Clip in 16x16 blocks first to avoid intersecting the full coastline for every cell."""
    blocks = defaultdict(list)
    for item in grid.plan(land.bounds)["tiles"]:
        x,y = item["index"]
        blocks[x//BLOCK, y//BLOCK].append(item)
    tree, rows = districts.layers["neighborhoods"]
    for (i,j), items in sorted(blocks.items()):
        x,y = i*BLOCK, j*BLOCK
        bounds = grid.tile_bounds(x,y)[:2] + grid.tile_bounds(x+BLOCK-1,y+BLOCK-1)[2:]
        block = geo.box(*bounds)
        section = block_clip(land, bounds)
        if not section.area:
            continue
        cells = geo.box(*zip(*(item["bounds"] for item in items)))
        areas = clip_areas(cells, section)
        slices = {k:clip_areas(cells, block_clip(z, bounds)) for k,z in zones.items()}
        districts_local = {}
        for n in sorted(tree.query(block)):
            part = tree.geometries[n].intersection(section)
            if part.area:
                districts_local[rows[n]["code"]] = clip_areas(cells, part)
        for pos, item in enumerate(items):
            if areas[pos] <= 0:
                continue
            del item["intersectionBounds"]  # The bounding rectangle is not the department polygon.
            item.update(areaM2=round(float(areas[pos]),6), zonesM2=shares(slices, pos),
                        neighborhoodsM2=shares(districts_local, pos))
            # A very narrow gap can collapse during two successive clips. Retry
            # directly against the original boundaries rather than reassigning area.
            if abs(sum(item["zonesM2"].values())-areas[pos]) > .0001:
                cell = cells[pos]
                inside = areal(land.intersection(cell))
                item["areaM2"] = round(inside.area, 6)
                layers = classify(inside, {k:areal(g.intersection(cell)) for k,g in raw.items()})
                direct = {k:round(z.area, 6) for k,z in layers.items()}
                item["zonesM2"] = {k:a for k,a in direct.items() if a > 0}
            require(abs(sum(item["zonesM2"].values())-item["areaM2"]) <= .00011,
                    f"Zone clipping mismatch at {item['id']}")
            yield item


def lidar_evidence(tiles, sheets):
    """Envelope coverage can rule out full support but cannot establish point density."""
    boxes = [geo.box(*s["bounds"]) for s in sheets]
    tree = geo.STRtree(boxes)
    for tile in tiles:
        halo = geo.box(*tile["processingBounds"])
        hits = sorted(tree.query(halo, predicate="intersects"))
        tile["sourceSheets"] = sorted(sheets[i]["id"] for i in hits)
        if any(not sheets[i]["available"] for i in hits):
            tile["missingUrls"] = sorted(sheets[i]["id"] for i in hits if not sheets[i]["available"])
        if not hits:
            status = "no-index-overlap"
        elif "missingUrls" in tile:
            status = "source-url-missing"
        elif not geo.union_all([boxes[i] for i in hits]).covers(halo):
            status = "partial-envelope"
        else:
            status = "envelope-covered"
        tile["lidar"] = status


def survey_evidence(tiles, surveys):
    """Accept the same municipal evidence as regional_growth without treating an unqueried cell as empty."""
    import regional_survey
    by_id = {t["id"]:t for t in tiles}
    for report in surveys:
        require(report["kind"] == "regional-urban-survey" and report["grid"] == GRID
                and 0 < report["candidateTiles"] == len(report["tiles"]) <= BLOCK**2,
                "Invalid regional survey")
        seen = set()
        window = grid.plan(report["bounds"])["tiles"]
        require(len(window) == report["candidateTiles"] and
                {t["id"] for t in window} == {t["id"] for t in report["tiles"]}, "Incomplete survey window")
        for row in report["tiles"]:
            key = row["id"]
            require(key not in seen and tuple(row["index"]) == index_of(key)
                    and row["bounds"] == grid.tile_bounds(*row["index"]), "Invalid survey cell")
            seen.add(key)
            tile = by_id.get(key)
            if not tile:
                continue  # Windows may extend beyond the coastline.
            expected = tile["lidar"] if tile["lidar"] in ("no-index-overlap","source-url-missing") else "sources-planned"
            evidence = row["evidence"]
            require(row["sourceSheets"] == tile["sourceSheets"] and row["sourceStatus"] == expected
                    and tile.get("evidence", evidence) == evidence, "Stale or conflicting municipal evidence")
            for k in regional_survey.LAYERS:
                count = evidence[k]["features"]
                require(type(count) is int and count >= 0 and all(
                    math.isfinite(evidence[k][m]) and evidence[k][m] >= 0 for m in ("areaM2", "lengthM")),
                    "Invalid survey measurement")
            tile["evidence"] = evidence


def prioritize(tiles, existing, excluded):
    """Distance counts shared-edge hops through survey prospects, never a promise of playability."""
    by_cell = {tuple(t["index"]):t for t in tiles}
    queue = deque()
    for cell, t in by_cell.items():
        t["edgeSteps"] = None
        if t["id"] in existing:
            t.update(status="certified", fronts=existing[t["id"]], edgeSteps=0)
            queue.append(cell)
        elif cell in excluded:
            t["status"] = "prior-repair"
        elif t["lidar"] != "envelope-covered":
            t["status"] = "check-lidar"
        elif "evidence" not in t:
            t["status"] = "survey"
        else:
            missing = [k for k in ("parcels","streets","sidewalks") if not t["evidence"][k]["features"]
                       or not t["evidence"][k]["lengthM" if k == "streets" else "areaM2"]]
            t.update(status="check-vectors" if missing else "candidate", missing=missing)
    while queue:
        x,y = queue.popleft()
        for cell in ((x-1,y),(x+1,y),(x,y-1),(x,y+1)):
            other = by_cell.get(cell)
            if other and other["edgeSteps"] is None and other["status"] in ("survey","candidate"):
                other["edgeSteps"] = by_cell[x,y]["edgeSteps"]+1
                queue.append(cell)

    # Each job is a non-overlapping, half-open input for regional_survey.py --indices.
    groups = defaultdict(list)
    for t in tiles:
        if t["status"] == "survey":
            x,y = t["index"]
            groups[x//BLOCK,y//BLOCK].append(t)
    jobs = []
    for group in groups.values():
        xs,ys = zip(*(t["index"] for t in group))
        window = [min(xs),min(ys),max(xs)+1,max(ys)+1]
        distance = min((t["edgeSteps"] for t in group if t["edgeSteps"] is not None), default=None)
        jobs.append(dict(indices=window, edgeSteps=distance, targets=sorted(t["id"] for t in group),
                         urbanM2=round(sum(t["zonesM2"].get("urban",0) for t in group), 6)))
    jobs.sort(key=lambda j:(j["edgeSteps"] is None, j["edgeSteps"], -j["urbanM2"], j["indices"]))
    ranks = {key:i for i,j in enumerate(jobs,1) for key in j["targets"]}
    for t in tiles:
        if t["id"] in ranks:
            t["surveyJob"] = ranks[t["id"]]
    return jobs


def coverage(rows):
    """Partial cells contribute only the area being measured."""
    done = [area for tile,area in rows if tile["status"] == "certified"]
    return dict(sectors=len(rows), certified=len(done), pending=len(rows)-len(done),
                areaM2=round(math.fsum(area for _,area in rows), 6), certifiedM2=round(math.fsum(done), 6))


def build(data, districts, index, revision, surveys=()):
    existing = baseline(index, revision)
    land, raw = boundaries(data)
    zones = classify(land, raw)
    tiles = sorted(partition(land, zones, districts, raw), key=lambda t:t["index"])
    require(existing.keys() <= {t["id"] for t in tiles}, "Baseline outside the department")
    lidar_evidence(tiles, data["sheets"])
    survey_evidence(tiles, surveys)
    repair = read(GROWTH/"selection.json")
    jobs = prioritize(tiles, existing, set(map(tuple, repair["excludedCells"])))
    department = coverage([(t,t["areaM2"]) for t in tiles])
    require(abs(department["areaM2"]-land.area) < .05, "Lost department area")
    by_zone = {k:coverage([(t,t["zonesM2"][k]) for t in tiles if k in t["zonesM2"]]) for k in ZONES}
    for key, geom in zones.items():
        require(abs(by_zone[key]["areaM2"]-geom.area) < .05, f"Lost category area for {key}")
    areas = {code:dict(name=name, **coverage([(t,t["neighborhoodsM2"][code]) for t in tiles
                                              if code in t["neighborhoodsM2"]]))
             for code,name in districts.names("neighborhoods").items()}
    remaining = [t for t in tiles if t["status"] != "certified"]
    workload = dict(status=Counter(t["status"] for t in tiles), pendingLidar=Counter(t["lidar"] for t in remaining),
                    pendingSheets=len({s for t in remaining for s in t["sourceSheets"]}),
                    disconnected=sum(t["edgeSteps"] is None and t["status"] in ("survey","candidate")
                                     for t in remaining),
                    adjacent=sum(t["edgeSteps"] == 1 for t in remaining), surveyJobs=len(jobs),
                    surveyCells=sum((x1-x)*(y1-y) for x,y,x1,y1 in (j["indices"] for j in jobs)))
    return seal(dict(kind="regional-territory", schemaVersion=1, grid=GRID, planningOnly=True,
                     worldRevision=revision, indexRevision=index["revision"], boundaryRevision=data["revision"],
                     neighborhoodRevision=districts.revision, sources=data["sources"]+["mapstore-tematicas:zon_v_sig_barrios"], department=department,
                     zones=by_zone, neighborhoods=areas, workload=workload, surveyJobs=jobs, tiles=tiles))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=Path, default=sources.SOURCE)
    parser.add_argument("--index", type=Path, default=INDEX)
    parser.add_argument("--world-revision", default=WORLD)
    parser.add_argument("--survey", type=Path, action="append", default=[])
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    require(not args.out.exists(), "Choose a new output directory")
    plan = build(sources.load(args.sources), neighborhoods.Geography(read(neighborhoods.REFERENCE)),
                 read(args.index), args.world_revision, [read(path) for path in args.survey])
    from regional_territory_report import export
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out.parent) as tmp:
        dest = Path(tmp)/"coverage"
        dest.mkdir()
        export(dest, plan)
        dest.rename(args.out)
    logging.info("Plan %s, department %s, workload %s", plan["revision"], plan["department"], plan["workload"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
