"""Review uncertain placements without moving inventory points or clearing flags."""
from collections import Counter

import numpy as np
from scipy.spatial import cKDTree
from shapely import Point

from regional_props import prototype_for
from regional_props_spatial import radius

ACTIONS = {
    "canopy-peak-not-surveyed-trunk": "survey-trunk",
    "no-matching-2024-canopy": "verify-canopy",
    "live-container-inventory-unavailable": "refresh-container-inventory",
    "verify-shelter-footprint": "survey-shelter",
    "sidewalk-blockage": "check-pedestrian-clearance",
}


def tree_links(items, trees, origin):
    """Reserve local observations for unique, nearby, same-species trees only."""
    if not trees:
        return {}
    spatial = cKDTree(np.array([t[:2] for t in trees])+origin)
    links = {}
    for item in items:
        if item["kind"] != "tree" or not item.get("species") or item["species"] == "LiDAR":
            continue
        hits = spatial.query_ball_point(item["worldPosition"][:2], .5)
        links[item["id"]] = [i for i in hits if trees[i][5] == item["species"]]
    claims = Counter(i for group in links.values() for i in group)
    return {key: group[0] for key, group in links.items() if len(group) == 1 and claims[group[0]] == 1}


def review(items, trees, links, road):
    updated, rows = [], []
    for item in items:
        reason = item.get("reviewReason")
        if not reason:
            updated.append(item)
            continue
        row = dict(id=item["id"], reason=reason, nextAction=ACTIONS.get(reason, "manual-review"))
        point = Point(item["worldPosition"][:2])
        distance = road.distance(point) if not road.is_empty else float("inf")
        # Early campaigns predate the persisted clearance field.
        clearance = item.get("placementRadiusM", radius(item))
        if distance < clearance:
            row["clearanceM"] = clearance
            row["roadEncroachmentM"] = round(clearance-distance, 4)
            # A canopy peak is not evidence of a trunk on a road. Never hide a surveyed tree.
            if (reason == "canopy-peak-not-surveyed-trunk" and item["evidence"] == "inferred-lidar-canopy"
                    and row["roadEncroachmentM"] > .02):
                row.update(before=dict(visible=True), preview=dict(visible=False))
                rows.append(row)
                continue
        candidate = item.copy()
        if reason == "sidewalk-blockage" and item["prototype"] == "bus_shelter":
            candidate["shelterWithheld"] = True
        if reason == "no-matching-2024-canopy" and item["id"] in links:
            index = links[item["id"]]
            _, _, z, height, crown, _ = trees[index]
            generic = item["heightSource"] == "generic-estimate"
            if (abs(z-item["worldPosition"][2]) <= 1 and 2 <= height <= 30 and .5 <= crown <= 8
                    and (generic or abs(height-item["heightM"]) <= 1)):
                candidate.update(radiusM=crown, radiusSource="local-canopy-preview")
                if generic:
                    candidate.update(heightM=height, heightSource="local-canopy-preview")
                row["localTreeIndex"] = index
        if candidate != item:
            candidate["prototype"], candidate["previewScale"] = prototype_for(candidate)
            candidate["placementRadiusM"] = radius(candidate)
            if candidate["placementRadiusM"] > clearance:
                row["deferred"] = "larger-placement-radius"
                candidate = item
            else:
                delta = {k: v for k, v in candidate.items() if v != item.get(k)}
                row.update(before={k: item.get(k) for k in delta}, preview=delta)
                if "roadEncroachmentM" in row:
                    row["previewEncroachmentM"] = round(max(0, candidate["placementRadiusM"]-distance), 4)
        updated.append(candidate)
        rows.append(row)
    return updated, rows
