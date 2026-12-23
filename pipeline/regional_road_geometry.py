"""Reconstruct inspection paths in metres without extending paint across missing data."""
from collections import defaultdict
from itertools import combinations
import math
import re

import shapely as geo

from regional_road_paint import STEP
from regional_world import require


def pattern(profile):
    """Classify only a dense span or a repeated cadence within a single scan."""
    if profile.count("1") >= .88*len(profile) and "00" not in profile:
        return "solid"
    # Close a single dark sample for classification only. Output paths retain every gap.
    smooth = re.sub("(?<=1)0(?=1)", "1", profile)
    dashes = list(re.finditer("1+", smooth))
    if len(dashes) >= 3:
        lengths = [(d.end()-d.start())*STEP for d in dashes]
        gaps = [(b.start()-a.end())*STEP for a, b in zip(dashes, dashes[1:])]
        if (min(lengths) >= 1 and max(lengths) <= 5 and max(lengths)-min(lengths) <= .75
                and min(gaps) >= .75 and max(gaps)-min(gaps) <= .5):
            return "dashed"
    return "irregular"


def paths(row):
    """Map contiguous bright sample centres back to the original measured segment."""
    a, b = row["pathXY"]
    require(len(a) == len(b) == 2, "Expected 2D paint")
    length = math.dist(a, b)
    require(length > 0 and math.isfinite(length), "Degenerate paint")
    profile = row.get("profile")
    if profile is None:
        return []
    require(re.fullmatch("1[01]*1", profile) and abs(STEP*(len(profile)-1)-length) <= .002
            and STEP*profile.count("1") == row["supportM"], "Invalid line profile")

    def point(i):
        return [round(x+(y-x)*i/(len(profile)-1), 3) for x, y in zip(a, b)]

    return [[point(m.start()), point(m.end()-1)] for m in re.finditer("11+", profile)]


def pairs_for_probe(rows):
    """Exclude incidental white lines outside a possible crossing pair."""
    lines = {r["id"]: geo.LineString(r["pathXY"]) for r in rows}
    pairs = defaultdict(list)
    for a, b in combinations(sorted(lines), 2):
        if 2 <= lines[a].distance(lines[b]) <= 5:
            pairs[a].append(b)
            pairs[b].append(a)
    return pairs


def inspect_lines(tile):
    probes = {tuple(p["source"]): p for p in tile["probes"]}
    groups = defaultdict(list)
    for line in tile["paint"]:
        groups[tuple(line["source"])].append(line)
    for ref, rows in groups.items():
        probe = probes.get(ref)
        if ref[0] in ("controls", "crossings", "reviewedZebras"):
            require(probe and probe["result"] in ("stop-line-candidate", "paired-lines-candidate")
                    and probe["headingVotes"] >= 2, "Missing stable transverse probe")
        paired = probe and probe["result"] == "paired-lines-candidate"
        partners = pairs_for_probe(rows) if paired else {}
        for row in rows:
            segments = paths(row)
            profile = row.get("profile")
            item = dict(id=row["id"], source=row["source"], color=row["color"],
                        kind="longitudinal", pathsXY=segments, status="candidate")
            if probe:
                item.update(kind="crossing-line" if paired else "stop-line",
                            headingVotes=probe["headingVotes"])
                if paired:
                    item["partners"] = partners.get(row["id"], [])
                elif len(rows) > 1:
                    item["otherStopLines"] = sorted(r["id"] for r in rows if r != row)
                if "controlFeature" in probe:
                    item["controlFeature"] = probe["controlFeature"]
            if not profile:
                item.update(status="missing-profile")
            elif probe:
                if (profile.count("1") < .75*len(profile) or "000" in profile
                        or sum(math.dist(*p) for p in segments) < 2):
                    item.update(status="fragmented")
            else:
                item["kind"] = pattern(profile)
                if item["kind"] == "irregular":
                    item.update(status="irregular")
            yield item


def components(graph):
    remaining = set(graph)
    for key in sorted(graph):
        if key not in remaining:
            continue
        pending, group = [key], set()
        while pending:
            current = pending.pop()
            if current in remaining:
                remaining.remove(current)
                group.add(current)
                pending.extend(graph[current])
        yield sorted(group)


def disagreement(a, b, items):
    if a["color"] != b["color"]:
        return "different-colors"
    if items[a["id"]]["kind"] != items[b["id"]]["kind"]:
        return "different-patterns"
    line, other = sorted([geo.LineString(row["pathXY"]) for row in (a, b)], key=lambda s: -s.length)
    u, v = (math.atan2(q[1]-p[1], q[0]-p[0]) for p, q in (line.coords, other.coords))
    if abs(math.cos(u-v)) < math.cos(math.radians(3)):
        return "different-headings"
    # Half-width below one raster pixel. Avoid merging adjacent parallel markings.
    overlap = line.buffer(.2, cap_style="flat").intersection(other).length
    if overlap < .8*other.length:
        return "partial-overlap"
    return None


def reconcile(rows, items):
    """Each overlap component needs pairwise agreement. A-B-C chains cannot collapse A and C."""
    graph = {key: set(r["reviewWith"]) for key, r in rows.items() if r.get("reviewWith")}
    for key, others in graph.items():
        require(key not in others and all(key in graph.get(o, ()) for o in others), "Broken overlap link")
    for group in components(graph):
        reasons = {disagreement(rows[a], rows[b], items) if b in graph[a] else "indirect-overlap"
                   for a, b in combinations(group, 2)}
        reasons.discard(None)
        if reasons:
            for k in group:
                items[k].update(status="overlap-review", reasons=sorted(reasons), group=group)
            continue
        # Select observed geometry only. Never average endpoints or invent a connecting tail.
        winner = min(group, key=lambda k: (items[k]["status"] != "candidate", -rows[k]["supportM"], k))
        items[winner]["observations"] = group
        for k in group:
            if k != winner:
                items[k].update(status="duplicate", representedBy=winner)
    # A single surviving boundary is insufficient for a paired crossing.
    for item in items.values():
        if "partners" in item and item["status"] == "candidate":
            available = [k for k in item["partners"] if items[k]["status"] == "candidate"]
            if len(available) != 1 or len(item["partners"]) != 1 or len(items[available[0]]["partners"]) != 1:
                item.update(status="uncertain-pair")
    # Several stable transverse lines at a signal can be a crossing or unrelated paint.
    uncertain = [item for item in items.values() if item["status"] == "candidate"
                 and any(items[k]["status"] == "candidate" for k in item.get("otherStopLines", []))]
    for item in uncertain:
        item.update(status="multiple-stop-lines")
    for item in items.values():
        if item["status"] != "candidate":
            item.pop("pathsXY")


def zebra_groups(tiles):
    """Keep one measured set per site. Avoid double paint from nearby network and OSM probes."""
    sites, points = {}, []
    for tile in tiles:
        for i, p in enumerate(tile["probes"]):
            if p["result"] != "zebra-candidate":
                continue
            paths_xy = p.get("stripePathsXY", [])
            require(p["headingVotes"] >= 2 and (not paths_xy or len(paths_xy) >= 4)
                    and all(1-.002 <= math.dist(*line) <= 2+.002 and
                            all(math.dist(xy, p["worldXY"]) < 20 for xy in line) for line in paths_xy),
                    "Invalid zebra cores")
            key = (tile["id"], i)
            points.append(geo.Point(p["worldXY"]))
            sites[key] = dict(source=p["source"], worldXY=p["worldXY"], headingVotes=p["headingVotes"],
                              pathsXY=paths_xy, status="candidate" if paths_xy else "insufficient-cores")
    keys = list(sites)
    tree = geo.STRtree(points)
    graph = {key: {keys[j] for j in tree.query(point, predicate="dwithin", distance=3)}
             for key, point in zip(keys, points)}
    for group in components(graph):
        if len(group) == 1:
            continue
        # Nearby crosswalks can be distinct. Suppress both unless measured cores agree.
        winner = min(group, key=lambda k: (-len(sites[k]["pathsXY"]), -sites[k]["headingVotes"], k))
        reference = geo.MultiLineString(sites[winner]["pathsXY"])
        if all(sites[k]["pathsXY"] and reference.hausdorff_distance(
                geo.MultiLineString(sites[k]["pathsXY"])) <= .5 for k in group):
            for k in group:
                if k != winner:
                    sites[k].update(status="duplicate", representedBy=list(winner))
        else:
            for k in group:
                sites[k].update(status="nearby-probes")
    for key, site in sites.items():
        if site["status"] != "candidate":
            site.pop("pathsXY")
        site["probeIndex"] = key[1]
    return sites
