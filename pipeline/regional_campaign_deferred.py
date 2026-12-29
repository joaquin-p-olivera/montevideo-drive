"""Recover one bounded set of disputed owners from a completed checkpoint."""
from collections import Counter
from dataclasses import replace
import logging
from pathlib import Path
import tempfile

from shapely.geometry import Point, shape

import regional_campaign as campaign
from regional_campaign_plan import prospects
from regional_compose import compose
import regional_expansion as expansion
import regional_fronts as fronts
from regional_incremental import Generation
from regional_orchestrator import descriptors
from regional_props_mesh import write_preview
from regional_props_spatial import radius
from regional_world import digest, encoded, glb_json, read, require


def rectangles(cells, certified, limit):
    """Cover the exact set, allowing singletons only at a verified edge."""
    remaining, reached = set(cells), set(certified)
    require(0 < len(remaining) <= limit <= 12, "Recovery must fit one batch")
    blocks = []
    while remaining:
        choices = []
        for x, y in sorted(remaining):
            for w in range(1, 5):
                for h in range(1, 5):
                    block = {(x+i, y+j) for i in range(w) for j in range(h)}
                    if not block <= remaining or len(block) > 8:
                        continue
                    if any((a+dx, b+dy) in reached for a, b in block
                           for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                        choices.append(sorted(block))
        require(choices, "Deferred owners are disconnected from the checkpoint")
        best = max(choices, key=len)
        blocks.append([list(c) for c in best])
        remaining.difference_update(best)
        reached.update(best)
    return blocks


def evidence(root, world, wanted):
    """Only restore external polygons explicitly referenced by a frozen core."""
    references = {(ref["id"], ref["owner"]) for t in world["tiles"]
                  for ref in t["missingBuildingReferences"] if ref["owner"] in wanted}
    records = {}
    for region in world["regions"]:
        for f in read(root/region["footprints"]["path"])["features"]:
            if (f["id"], f["properties"]["owner"]) in references:
                records[f["id"]] = f
    require({(k, v["properties"]["owner"]) for k, v in records.items()} == references,
            "Missing original boundary evidence")
    return records


def corrections(tile, instances, records):
    """Reduce preview occupancy without inventing a new surveyed location."""
    changes = []
    retained = []
    polygons = [(bid, shape(records[bid]["geometry"])) for bid in sorted(
        ref["id"] for ref in tile["missingBuildingReferences"] if ref["id"] in records)]
    for item in instances:
        point = Point(*item["worldPosition"][:2])
        hits = [(point.distance(g), bid) for bid, g in polygons if point.distance(g) < max(.15, radius(item))-1e-6]
        if not hits:
            retained.append(item)
            continue
        distance, bid = min(hits)
        if item["kind"] == "bus_stop" and item["prototype"] == "bus_shelter":
            marker = dict(item, prototype="bus_stop", shelterWithheld="boundary-clearance",
                          reviewReason="verify-shelter-footprint")
            # This field opts an entire package into modern placement validation.
            # Preserve the source schema and check the actual marker in either case.
            if "placementRadiusM" in marker:
                marker["placementRadiusM"] = radius(marker)
            require(distance >= radius(marker), "Surveyed stop needs manual review")
            retained.append(marker)
            action = "retain-stop-marker"
        else:
            require(item["kind"] == "tree" and item["evidence"] == "inferred-lidar-canopy"
                    and item.get("reviewReason") == "canopy-peak-not-surveyed-trunk",
                    "Conflict with a surveyed object requires review")
            action = "review-inferred-trunk"
        changes.append(dict(tile=tile["id"], id=item["id"], building=bid, clearanceM=distance,
                            radiusM=radius(item), action=action))
    return retained, changes


def save(folder, data, mesh=False):
    sha = digest(data)
    path = f"assets/{sha}.glb" if mesh else f"metadata/{sha}.json"
    if not (folder/path).exists():
        (folder/path).write_bytes(data)
    return dict(path=path, bytes=len(data), sha256=sha)


def revise(folder, source, records):
    report = read(folder/source["reports"]["props"]["path"])
    rows = {r["id"]: r for r in report["sectors"]}
    changes = []
    for tile in source["tiles"]:
        if not any(ref["id"] in records for ref in tile["missingBuildingReferences"]):
            continue
        meta = read(folder/tile["metadata"]["props"]["path"])
        items, trace = corrections(tile, meta["instances"], records)
        if not trace:
            continue
        require(items, "Empty prop preview after recovery")
        changes.extend(trace)
        removed = len(meta["instances"])-len(items)
        meta["boundaryReview"] = [i for i in meta["instances"] if i["id"] in {r["id"] for r in trace}]
        meta["instances"] = items
        meta["preview"] = write_preview(folder/"preview.glb", items)
        data = (folder/"preview.glb").read_bytes()
        require(Counter(n["name"] for n in glb_json(data)["nodes"]) == Counter(i["id"] for i in items),
                "Recovery preview differs from retained instances")
        tile["assets"]["props"] = save(folder, data, True)
        tile["metadata"]["props"] = save(folder, encoded(meta))
        tile["coverage"]["props"] = len(items)
        rows[tile["id"]].update(instances=len(items), byKind=Counter(i["kind"] for i in items),
                                byEvidence=Counter(i["evidence"] for i in items), preview=meta["preview"],
                                adjusted=sum(i["sourceShiftM"] > 1e-6 for i in items))
        report["validation"]["instances"] -= removed
    if changes:
        if "review" in source:
            review = read(folder/source["review"]["path"])
            affected = {row["id"] for row in changes}
            review["placedRequiringReview"] = [item for item in review["placedRequiringReview"]
                                                if item["id"] not in affected]
            for tile in source["tiles"]:
                meta = read(folder/tile["metadata"]["props"]["path"])
                review["placedRequiringReview"].extend(i for i in meta["instances"] if i["id"] in affected)
                for item in meta.get("boundaryReview", []):
                    if item["id"] in affected and item["kind"] == "tree":
                        review["unplaced"].append(dict(item, reason="boundary-clearance"))
            report["placedRequiringReview"] = len(review["placedRequiringReview"])
            report["unplacedInCore"] = Counter(i["reason"] for i in review["unplaced"])
            source["review"] = save(folder, encoded(review))
        report["boundaryCorrections"] = changes
        source["reports"]["props"] = save(folder, encoded(report))
        del source["revision"]
        source["revision"] = digest(encoded(source))
    return changes


def prepare_seed(seed, world, records, work):
    """Recompose a derived baseline. Keep the recovered parent and all of its files immutable."""
    inputs, changes = [], []
    dest = work/"corrected"
    with tempfile.TemporaryDirectory(dir=work) as temp:
        for region in world["regions"]:
            source = read(seed.world/region["sourceCatalog"]["path"])
            folder = Path(temp)/str(len(inputs))
            folder.mkdir()
            for entry, _, _ in descriptors(source):
                path = folder/entry["path"]
                path.parent.mkdir(exist_ok=True)
                if not path.exists():
                    path.hardlink_to(seed.world/entry["path"])
            changes.extend(revise(folder, source, records))
            (folder/"world.json").write_bytes(encoded(source))
            inputs.append((region["id"], folder))
        if not changes:
            return seed, []
        compose(inputs, dest, work.parent/"diagnostics/parent-audit.json")
    updated = read(dest/"world.json")
    revision = updated["revision"]
    before = {t["id"]: t for t in world["tiles"]}
    touched = {c["tile"] for c in changes}
    for tile in updated["tiles"]:
        old = before[tile["id"]]
        for field in ("metadata", "assets", "coverage"):
            for key, value in old[field].items():
                if key != "props" or tile["id"] not in touched:
                    require(tile[field][key] == value, "Unexpected change to parent layers")
    observations = read(seed.observations)
    observations.update(priorRevision=observations.pop("revision"), worldRevision=revision)
    observations = campaign.seal(observations)
    campaign.atomic(work/"prior.json", observations)
    fronts.build(dest, revision, work/"corrected-cache", work/"corrected-index", observations,
                 generation=Generation(work/"corrected-generation", seed.reuse))
    logging.info("Derived baseline %s with %d boundary corrections", revision, len(changes))
    return replace(seed, world=dest, revision=revision, index=work/"corrected-index/index.json",
                   observations=work/"prior.json"), changes


def recover(seed, prior, certificate, request, data, districts, catalog, work):
    world, _ = seed.validate()
    wanted = {sid for row in prior.get("repairs", []) for sid in row["deferred"]}
    wanted.difference_update(t["id"] for t in world["tiles"])
    require(0 < len(wanted) <= request["batchSize"] <= 12 and prior.get("surveys"),
            "Expected a bounded unresolved set and pinned surveys")
    records = evidence(seed.world, world, wanted)
    parent = seed.revision
    seed, changes = prepare_seed(seed, world, records, work)
    world, index = seed.validate()
    request.update(baseline=seed.revision, parentWorld=parent, parentCertificate=certificate,
                   count=len(wanted), frontier=sorted(wanted), targetTotal=len(world["tiles"])+len(wanted),
                   deferred=True, priorOwners=[])
    plan, surveys, certified, rows = prospects(request, index, data, districts, catalog, None,
                                               pinned=prior["surveys"])
    require({row["id"] for row in rows.values()} == wanted, "Deferred survey coverage changed")
    selected = [rows[c] for c in sorted(rows)]
    expansion.check_catalog(data, catalog, selected)
    blocks = rectangles(rows, certified, request["batchSize"])
    return seed, campaign.seal(dict(kind="regional-campaign-plan", schemaVersion=1, request=request,
        territoryRevision=plan["revision"], neighborhoodRevision=districts.revision,
        boundaryRevision=data["revision"], indexRevision=index["revision"],
        surveyDigests=[digest(encoded(s)) for s in surveys], eligible=len(rows),
        groups=[blocks], selected=selected, boundaryCorrections=changes, boundaryRecords=records))
