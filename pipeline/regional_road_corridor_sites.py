"""Check crosswalks, transverse stop bars and ambiguous controls against nearby evidence."""
from collections import defaultdict
from itertools import combinations
import math

import shapely as geo

from regional_world import require


def common(a, b):
    return min(a["span"][1], b["span"][1])-max(a["span"][0], b["span"][0])


def length(line):
    return sum(math.dist(*p) for p in line["pathsXY"])


def stable(line, frame):
    return any(abs(line["offsetM"]-other["offsetM"]) <= .5 and common(line, other) >= 8
               and length(other) >= 1.75 for other in frame["lines"])


def crossing(frames):
    """Require independent angular support for the same two boundaries."""
    middle = frames[1]
    if any(f["stripes"] for f in frames):
        if middle["stripes"]:
            reference = geo.MultiLineString(middle["stripes"])
            votes = sum(bool(f["stripes"]) and reference.hausdorff_distance(
                geo.MultiLineString(f["stripes"])) <= 1 for f in frames)
            if votes >= 2:
                return dict(kind="zebra", pathsXY=middle["extended"], headingVotes=votes)
        return None
    options = []
    for a, b in combinations(middle["lines"], 2):
        gap = b["offsetM"]-a["offsetM"]
        if not (2.5 <= gap <= 5 and a["offsetM"] <= .5 and b["offsetM"] >= -.5
                and common(a, b) >= 16 and min(length(a), length(b)) >= 2.25):
            continue
        votes = sum(stable(a, f) and stable(b, f) for f in frames)
        if votes >= 2:
            options.append(dict(kind="paired", separationM=gap, headingVotes=votes,
                                boundarySplit=len(a["pathsXY"]), pathsXY=a["pathsXY"]+b["pathsXY"]))
    return options[0] if len(options) == 1 else None


def stop_bar(frames):
    if any(f["stripes"] for f in frames):
        return None
    choices = []
    for line in frames[1]["lines"]:
        span = .25*(line["span"][1]-line["span"][0])
        if length(line) < max(2.5, .8*span) or abs(line["offsetM"]) > 4:
            continue
        if sum(stable(line, f) for f in frames) == 3:
            choices.append(line)
    if len(choices) == 1:
        return dict(kind="stop-line", pathsXY=choices[0]["pathsXY"], headingVotes=3)


def sites(tile, scan):
    probes = {tuple(p["source"]): p for p in tile["probes"]}
    nodes = {n["osmId"]: n for n in tile["controls"]}
    for entry in scan["probes"]:
        ref = tuple(entry["source"])
        probe = probes[ref]
        if probe["result"] in ("marking-conflict", "road-mismatch", "ambiguous-axis"):
            continue
        node = nodes[ref[1]] if ref[0] == "controls" else {}
        if node.get("tags", {}).get("crossing") == "unmarked":
            continue
        frames = entry["frames"]
        require(len(frames) == 3, "Missing transverse heading")
        if ref[0] == "crossings" or node["kind"] == "crossing" or "crossing" in node["tags"]:
            item = crossing(frames)
        else:
            item = stop_bar(frames)
        if item:
            item.update(source=list(ref), worldXY=probe["worldXY"], color="white",
                        confidence="strong" if item["headingVotes"] == 3 else "moderate")
            yield tile["id"], item


def enrich(tiles, records, baseline, additions, reference):
    """Attach context to outstanding cases. Never resolve a legal priority by proximity."""
    axes, shapes = [], []
    for record in records.values():
        for part in record["parts"]:
            axes.append(part["axis"])
            shapes.append(geo.LineString(part["pts"]))
    tree = geo.STRtree(shapes)

    def nearby(xy):
        return {axes[j] for j in tree.query(geo.Point(xy), predicate="dwithin", distance=5)}

    bars = defaultdict(list)
    for sid, base in baseline.items():
        for line in base["paint"]+additions[sid]:
            if line["kind"] == "stop-line" and line.get("status") == "candidate":
                bars[tuple(line["source"])].append(line["id"])
    for tile in tiles:
        for control in baseline[tile["id"]]["controlReviews"]:
            feature_axes = nearby(control["worldXY"])
            for option in control["candidates"]:
                osm = option["osmId"]
                option["commonAxes"] = sorted(nearby(option["worldXY"]) & feature_axes)
                option["stopBarIds"] = sorted(bars["controls", osm])
                option["reviewedSites"] = [s["name"] for s in reference["signals"]
                    if control["kind"] == "traffic_signals" and osm in s["osm_nodes"]
                    and control["featureId"] in s["mapillary_features"]]
            control["evidence"] = ("conflict" if control["decision"] == "stop-yield-conflict" else
                                   "reviewed-site" if any(c["reviewedSites"] for c in control["candidates"]) else
                                   "shared-axis" if any(c["commonAxes"] for c in control["candidates"]) else
                                   "insufficient")
