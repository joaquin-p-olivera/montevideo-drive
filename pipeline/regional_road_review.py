"""Export inspection geometry and independent, conservative traffic-control matches."""
from collections import Counter, defaultdict
import gzip
import json
import math

import shapely as geo

from regional_world import digest, encoded, index_of, require
from world_grid import GRID, tile_at, tile_bounds, tile_id

MATCH_M = 12.
CONTROLS = {"traffic_signals", "stop", "give_way"}
STABLE = {"paired-lines-candidate", "zebra-candidate", "stop-line-candidate"}


def correlate(features, nodes):
    """Require one-to-one agreement, including across a grid boundary."""
    index = geo.STRtree([geo.Point(node["worldXY"]) for node in nodes])
    matches = defaultdict(list)
    reverse = Counter()
    conflicts = set()
    for i, feature in enumerate(features):
        kind = feature["kind"]
        if kind not in CONTROLS:
            continue
        point = geo.Point(feature["worldXY"])
        for j in index.query(point, predicate="dwithin", distance=MATCH_M):
            other = nodes[j]["kind"]
            if kind == other:
                matches[i].append(j)
                reverse[j] += 1
            elif {kind, other} == {"stop", "give_way"}:
                conflicts.add(i)

    for i, row in enumerate(features):
        nearby = matches[i]
        if i in conflicts:
            row["agreement"] = "review-stop-or-yield"
        elif not nearby:
            row["agreement"] = "unmatched" if row["kind"] in CONTROLS else "context"
        elif len(nearby) > 1 or reverse[nearby[0]] != 1:
            row["agreement"] = "ambiguous"
        else:
            node = nodes[nearby[0]]
            row.update(agreement="same-class", osmId=node["osmId"],
                       distanceM=round(math.dist(row["worldXY"], node["worldXY"]), 3))
            node["mapillaryId"] = row["id"]


def feature_copy(item, sid):
    """Discard previous spatial associations and any non-evidence fields."""
    require(str(item["id"]).isdecimal() and tile_id(*tile_at(*item["worldXY"])) == sid,
            "Invalid Mapillary feature or owner")
    return {k: item[k] for k in ("id", "kind", "worldXY", "lastSeen", "value") if k in item}


def paint_row(source, probe):
    # Longitudinal probes and the transverse detector measure actual segments.
    # Zebra stripe cores stay on their crossing probe, separate from line detections.
    row = dict(source=source, color=probe["color"], pathXY=probe["pathXY"], supportM=probe["supportM"])
    if "profile" in probe:
        row["profile"] = probe["profile"]
    return row


def review_tile(tile, features):
    controls, paint, probes = [], [], []
    for axis in tile["axes"]:
        for line in axis["longitudinalCandidates"]:
            paint.append(paint_row([axis["axis"], axis["part"]], line))
    for site in tile["controls"]:
        controls.append({k: site[k] for k in ("kind", "osmId", "worldXY", "date", "tags")})
    for group, key in (("controls", "osmId"), ("crossings", "edgeId"), ("reviewedZebras", None)):
        for i, site in enumerate(tile[group]):
            if "paint" not in site:
                continue
            p = site["paint"]
            ref = [group, site[key] if key else i]
            status = "marking-conflict" if site.get("markingConflict") else p["result"]
            probes.append(dict(source=ref, worldXY=site["worldXY"], result=status,
                               headingVotes=p.get("headingVotes"), stripeCount=p.get("stripeCount")))
            if status == "zebra-candidate" and "stripePathsXY" in p:
                probes[-1]["stripePathsXY"] = p["stripePathsXY"]
            if status in STABLE and status != "zebra-candidate":
                for line in p["lines"]:
                    if line["color"] == "white":
                        paint.append(paint_row(ref, line))
    row = dict(id=tile["id"], origin=tile_bounds(*index_of(tile["id"]))[:2], image=tile["image"],
               controls=controls, signs=features, paint=paint, probes=probes)
    if "corridor" in tile:
        row["corridor"] = tile["corridor"]
    return row


def link_probes(tiles):
    """Distinguish direct control matches from nearby warning signs."""
    warnings = [f for t in tiles for f in t["signs"]
                if f.get("value", "").startswith("warning--pedestrians-crossing--")]
    tree = geo.STRtree([geo.Point(w["worldXY"]) for w in warnings])
    for tile in tiles:
        controls = {n["osmId"]: n for n in tile["controls"]}
        for probe in tile["probes"]:
            group, key = probe["source"]
            node = controls[key] if group == "controls" else {}
            if "mapillaryId" in node:
                probe["controlFeature"] = node["mapillaryId"]
            if group != "controls" or node["kind"] == "crossing" or "crossing" in node["tags"]:
                hits = tree.query(geo.Point(probe["worldXY"]), predicate="dwithin", distance=15)
                if len(hits):
                    probe["nearbyWarnings"] = sorted(warnings[i]["id"] for i in hits)


def flag_overlaps(tiles):
    """Keep both observations for review instead of painting a segment twice."""
    lines = []
    for tile in tiles:
        for row in tile["paint"]:
            key = [tile["id"], row["source"], sorted(row["pathXY"]), row["color"]]
            row["id"] = digest(encoded(key))[:24]
            lines.append(row)
    require(len({r["id"] for r in lines}) == len(lines), "Duplicate observation")
    shapes = [geo.LineString(r["pathXY"]) for r in lines]
    tree = geo.STRtree(shapes)
    for i, line in enumerate(shapes):
        for j in tree.query(line, predicate="dwithin", distance=.3):
            if i >= j:
                continue
            # A transverse point contact does not imply duplicate paint.
            shorter = min(line.length, shapes[j].length)
            if line.buffer(.3, cap_style="flat").intersection(shapes[j]).length >= .7 * shorter:
                lines[i].setdefault("reviewWith", []).append(lines[j]["id"])
                lines[j].setdefault("reviewWith", []).append(lines[i]["id"])
    for row in lines:
        if "reviewWith" in row:
            row["reviewWith"].sort()


def totals(tiles):
    counts = Counter(sectors=len(tiles))
    for tile in tiles:
        counts.update(dict(controls=len(tile["controls"]), features=len(tile["signs"]),
                           lines=len(tile["paint"]), probes=len(tile["probes"]),
                           linesToCompare=sum("reviewWith" in r for r in tile["paint"])))
        counts.update("agreement/"+f["agreement"] for f in tile["signs"])
        counts.update("probe/"+p["result"] for p in tile["probes"])
        counts.update(dict(probesNearWarnings=sum("nearbyWarnings" in p for p in tile["probes"]),
                           stopLineWithControl=sum(p["result"] == "stop-line-candidate" and
                                                   "controlFeature" in p for p in tile["probes"])))
    return dict(counts)


def export(tiles, sources, attribution, extra, receipts):
    rows, ids = [], set()
    for tile in tiles:
        sid = tile["id"]
        features = {}
        for item in tile["mapillary"] + extra.get(sid, []):
            feature = feature_copy(item, sid)
            key = feature["id"]
            require(features.setdefault(key, feature) == feature, "Conflicting Mapillary observations")
        require(not ids.intersection(features), "Duplicate Mapillary owner")
        ids.update(features)
        row = review_tile(tile, [features[k] for k in sorted(features)])
        row["survey"] = receipts[sid]
        rows.append(row)
    nodes = [node for row in rows for node in row["controls"]]
    require(len({n["osmId"] for n in nodes}) == len(nodes), "Duplicate OSM controls")
    correlate([s for row in rows for s in row["signs"]], nodes)
    link_probes(rows)
    flag_overlaps(rows)
    result = dict(kind="regional-road-review", schemaVersion=1, crs=GRID["crs"],
                  inspectionOnly=True, sources=sources, attribution=attribution,
                  totals=totals(rows), tiles=rows)
    result["revision"] = digest(encoded(result))
    return result


def load_pack(path):
    """Verify the portable review pack before writing individual inspection sectors."""
    with gzip.open(path, "rb") as stream:
        pack = json.load(stream)
    require(pack["kind"] == "regional-road-review" and pack["schemaVersion"] == 1
            and pack["crs"] == GRID["crs"] and pack["inspectionOnly"] is True
            and pack["revision"] == digest(encoded({k: v for k, v in pack.items() if k != "revision"}))
            and pack["totals"] == totals(pack["tiles"]), "Invalid road review pack")
    unique = set()
    for row in pack["tiles"]:
        sid = row["id"]
        require(sid not in unique and row["origin"] == tile_bounds(*index_of(sid))[:2], "Invalid review frame")
        unique.add(sid)
    return pack


def unpack(path, dest):
    pack = load_pack(path)
    dest.mkdir(parents=True)
    manifest = {k: v for k, v in pack.items() if k != "tiles"}
    manifest["tiles"] = []
    for row in pack["tiles"]:
        raw = encoded(row)
        (dest/(row["id"]+".json")).write_bytes(raw)
        manifest["tiles"].append({"id": row["id"], "sha256": digest(raw)})
    (dest/"index.json").write_bytes(encoded(manifest))
    return manifest
