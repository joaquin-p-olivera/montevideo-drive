"""Explain competing Mapillary/OSM candidates. Never infer right of way."""
from collections import defaultdict
from datetime import datetime, timezone
from itertools import combinations
import math

import shapely as geo

from regional_road_review import CONTROLS, MATCH_M
from regional_world import require

# A spatial preference is deliberately stricter than the initial search radius.
NEAR_M = 6
MARGIN_M = 2


def distinct(ranked):
    return ranked[0][0] <= NEAR_M and (len(ranked) == 1 or ranked[1][0]-ranked[0][0] >= MARGIN_M)


def inspect_controls(tiles):
    """Rank both directions globally, including rows that could veto a match."""
    nodes = [n for t in tiles for n in t["controls"] if n["kind"] in CONTROLS]
    tree = geo.STRtree([geo.Point(n["worldXY"]) for n in nodes])
    features = {f["id"]: f for t in tiles for f in t["signs"] if f["kind"] in CONTROLS}
    by_id = {n["osmId"]: n for n in nodes}
    require(len(features) == sum(f["kind"] in CONTROLS for t in tiles for f in t["signs"])
            and len(by_id) == len(nodes), "Duplicate control identifier")
    forward, reverse, conflicts = defaultdict(list), defaultdict(list), defaultdict(list)
    contested = set()
    for key, feature in features.items():
        point = geo.Point(feature["worldXY"])
        for j in tree.query(point, predicate="dwithin", distance=MATCH_M):
            node = nodes[j]
            osm = node["osmId"]
            distance = math.dist(feature["worldXY"], node["worldXY"])
            if feature["kind"] == node["kind"]:
                forward[key].append((distance, osm))
                reverse[osm].append((distance, key))
            elif {node["kind"], feature["kind"]} == {"stop", "give_way"}:
                conflicts[key].append((distance, osm))
                contested.add(osm)
    for ranks in (forward, reverse, conflicts):
        for rows in ranks.values():
            rows.sort()

    decisions = {}
    for key, feature in sorted(features.items()):
        status = feature["agreement"]
        if status not in ("ambiguous", "review-stop-or-yield"):
            continue
        same, opposite = forward[key], conflicts[key]
        require(bool(opposite) == (status == "review-stop-or-yield") and (opposite or same),
                "Inconsistent control candidates")
        seen = feature.get("lastSeen")
        day = datetime.fromtimestamp(seen/1000, timezone.utc).date().isoformat() if seen else None
        candidates = []
        for distance, osm in sorted(same+opposite):
            node = by_id[osm]
            date = node.get("date")
            candidates.append(dict(osmId=osm, kind=node["kind"], worldXY=node["worldXY"],
                                   distanceM=round(distance, 3), osmDate=date,
                                   seenAfterOsmEdit=day > date if day and date else None))
        result = dict(featureId=key, worldXY=feature["worldXY"], kind=feature["kind"],
                      seenDate=day, candidates=candidates, decision="unresolved")
        decisions[key] = result
        if opposite:
            result.update(decision="stop-yield-conflict")
            continue
        _, osm = same[0]
        peers = reverse[osm]
        result["competingIds"] = [k for _, k in peers if k != key]
        if osm in contested or any(conflicts[k] for _, k in peers):
            result.update(decision="contested-node")
            continue
        # Multiple close observations can support one site, not necessarily one pole.
        if (feature["kind"] != "traffic_signals" and len(peers) > 1 and peers[-1][0] <= NEAR_M
                and all(len(forward[k]) == 1 for _, k in peers)
                and all(math.dist(features[a]["worldXY"], features[b]["worldXY"]) <= 4
                        for (_, a), (_, b) in combinations(peers, 2))):
            result.update(decision="shared-site", preferredOsmId=osm)
        elif distinct(same) and distinct(peers) and peers[0][1] == key:
            result.update(decision="mutual-nearest", preferredOsmId=osm)
    return decisions
