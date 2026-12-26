"""Attach approved owner layers to the visual export of a restored expansion."""
from collections import Counter, defaultdict
import math

from regional_campaign import atomic, seal
from regional_props_mesh import write_preview
from regional_recovery_acceptance import color_gate, verify as verify_catalog
from regional_seams import primitives
from regional_world import digest, glb_json, read, require


def descriptor(root, path):
    data = path.read_bytes()
    return dict(path=path.relative_to(root).as_posix(), sha256=digest(data), bytes=len(data))


def resolve(tiles, catalog):
    """Resolve by exact ID and owner. A neighbor loads the owner's mesh, never a copy."""
    base, approved = {}, {}
    dependencies = defaultdict(lambda: defaultdict(set))
    for sid, tile in tiles.items():
        for bid in tile["buildingIds"]:
            require(bid not in base, "Duplicate certified building")
            base[bid] = sid
    for row in catalog["tiles"]:
        sid = row["id"]
        require(sid in tiles and tiles[sid]["origin"] == row["origin"], "Wrong approved frame")
        for building in row["buildings"]:
            bid = building["id"]
            support = set(building["supportTiles"])
            require(bid not in base and bid not in approved and sid in support and support <= tiles.keys(),
                    "Invalid fallback ownership")
            approved[bid] = sid
            for other in support-{sid}:
                dependencies[other][sid].add(bid)
    pending, resolved = [], []
    for sid, tile in sorted(tiles.items()):
        for ref in tile["missingBuildingReferences"]:
            bid, owner = ref["id"], ref["owner"]
            record = dict(tile=sid, id=bid, owner=owner)
            require(bid not in base, "Stale missing reference")
            if bid in approved:
                require(approved[bid] == owner and owner != sid, "Conflicting fallback reference")
                dependencies[sid][owner].add(bid)
                resolved.append(record)
            else:
                pending.append(dict(record, reason="owner-outside-world" if owner not in tiles else "held-owner"))
    return {sid: [dict(tile=k, ids=sorted(v)) for k, v in sorted(rows.items())]
            for sid, rows in dependencies.items()}, resolved, pending


def filter_props(root, row, items):
    """Rebuild visual proxies only. Keep every gameplay record and source ID."""
    ids = {p["id"] for p in row["props"]}
    require(len(ids) == len(row["props"]) and all(p["visible"] is False for p in row["props"]),
            "Invalid visibility changes")
    kept = []
    for item in items:
        if item["id"] in ids:
            require(item["owner"] == row["id"] and item["kind"] == "tree"
                    and item["evidence"] == "inferred-lidar-canopy"
                    and item["reviewReason"] == "canopy-peak-not-surveyed-trunk", "Unsafe prop override")
        else:
            kept.append(item)
    require(len(items)-len(kept) == len(ids) and ids <= {p["id"] for p in items}, "Missing prop identity")
    path = root/"applied"/(row["id"]+"-props.glb")
    path.parent.mkdir(exist_ok=True)
    write_preview(path, kept)
    nodes = glb_json(path.read_bytes()).get("nodes", [])
    require([n["name"] for n in nodes] == [i["id"] for i in kept], "Unexpected visual props")
    return descriptor(root, path)


def attach(root, world, certificate, report, pe, props):
    catalog_dir = root/"recovery/approved"
    catalog = verify_catalog(catalog_dir, report["approvals"]["revision"], certificate, world["revision"])
    tiles = {t["id"]: t for t in world["tiles"]}
    owners = {r["id"]: r for r in catalog["tiles"]}
    require(len(owners) == len(catalog["tiles"]) and len(pe) == len(tiles) and {t["id"] for t in pe} == tiles.keys(),
            "Invalid visual scope")
    deps, resolved, pending = resolve(tiles, catalog)
    totals = Counter(buildings=0, props=0, colors=0)
    for tile in pe:
        sid = tile["id"]
        if sid in deps:
            tile["fallbackDependencies"] = deps[sid]
        row = owners.get(sid)
        if not row:
            continue
        if row["buildings"]:
            require(row["supplement"] == sid+".glb", "Wrong supplement name")
            path = catalog_dir/row["supplement"]
            require(primitives(path.read_bytes()).keys() == {b["id"] for b in row["buildings"]},
                    "Incorrect fallback mesh")
            tile["assets"]["fallbackBuildings"] = descriptor(root, path)
        if row["props"]:
            tile["assets"]["props"] = filter_props(root, row, props[sid]["instances"])
        if row["colors"]:
            # The geometry pass already sampled these tints before the facade bake.
            tile["approvedWallIds"] = sorted(w["wallId"] for w in row["colors"])
        for key in totals:
            totals[key] += len(row[key])
    require(totals == catalog["totals"], "Partial application")
    return dict(approvedRevision=catalog["revision"], applied=dict(totals), resolved=resolved, pending=pending,
                dependencyLinks=sum(len(d["ids"]) for group in deps.values() for d in group))


def frontages(walls, observations, reasons):
    """Bind each segment to its actual building. Never infer a facade from a catalog hit."""
    result = []
    for wid, wall in sorted(walls.items()):
        (x, y), (u, v) = wall["endpoints"]
        row = dict(wallId=wid, buildingId=wall["building"], endpoints=wall["endpoints"],
                   alongGridBearingDeg=round(math.degrees(math.atan2(u-x, v-y)) % 360, 2))
        if wall["appearance"]:
            photo = observations.get(wid)
            require(photo, "Missing indexed observation")
            hold = color_gate(dict(wall, wallId=wid), photo)
            row.update(mapillary=photo["sources"], colorReview=hold, confidence=photo["confidence"])
        else:
            row["missing"] = reasons.get(wid, "no-measurement")
        result.append(row)
    return result


def review_sources(root, walls, index, added, observations):
    """Search providers once per missing owner, not once per wall."""
    from regional_completion_sources import scan

    require(index["observationRevision"] == observations["revision"], "Different frontage evidence")
    photos = {r["wallId"]: r for r in observations["walls"]}
    reports = {r["tile"]: r for r in observations["tiles"]}
    queue, sectors = [], []
    for sid in sorted(added):
        reasons = reports.get(sid, {}).get("recoveryViews", {}).get("pending", {})
        rows = frontages(walls[sid], photos, reasons)
        sectors.append(dict(id=sid, geometry=f"simulation/{sid}.json", fronts=rows))
        pending = [r["wallId"] for r in rows if "missing" in r]
        if pending:
            queue.append(dict(id=sid, walls=pending))
    common = dict(schemaVersion=1, index=index["revision"], worldRevision=index["worldRevision"], reviewOnly=True)
    gaps = seal(dict(common, kind="regional-source-queue", sectors=queue))
    folder = root/"sources"
    atomic(folder/"frontages.json", seal(dict(common, kind="regional-frontage-review", sectors=sectors)))
    atomic(folder/"gaps.json", gaps)
    ids = [r["id"] for r in queue]
    results = scan(gaps, ids, folder, 12, max_failures=3)
    if any(row[p]["status"] == "unavailable" for row in results.values() for p in ("commons", "panoramax")):
        # scan reuses successful or capped responses from the same sealed queue.
        results = scan(gaps, ids, folder, 12, max_failures=3)
    from regional_campaign_sightlines import candidates
    suggestions = candidates(sectors, results, index["revision"])
    atomic(folder/"sightlines.json", suggestions)
    return dict(reviewCandidates=len(suggestions["matches"]), pendingFronts=sum(len(r["walls"]) for r in queue), queriedOwners=len(queue),
                measuredFronts=sum("mapillary" in f for s in sectors for f in s["fronts"]),
                passingColorGate=sum(f.get("colorReview", "missing") is None for s in sectors for f in s["fronts"]),
                providers=read(folder/"summary.json")["providers"])


def incoming_links(tiles, added):
    """Native owner references added to previously certified tiles."""
    return [dict(tile=t["id"], owner=d["tile"], id=bid)
            for t in tiles if t["id"] not in added
            for d in t["buildingDependencies"] if d["tile"] in added for bid in d["ids"]]


def deliver(root, world, certificate, report, props, added, walls, index, receipt, plan, observations):
    pe_path = root/"pe.json"
    visual = read(pe_path)
    visual.pop("revision")
    audit = attach(root, world, certificate, report, visual["tiles"], props)
    visual["approvedRevision"] = audit["approvedRevision"]
    atomic(pe_path, seal(visual))
    sources = review_sources(root, walls, index, added, observations)
    rejected = [(t["id"], b) for t in report["sectors"] for b in t["rejected"]]
    missing = [dict(tile=sid, id=b["id"], needed=b["support"]["missingTiles"])
               for sid, b in rejected if b["support"].get("missingTiles")]
    audit.update(added=sorted(added), incomingLinks=incoming_links(world["tiles"], added),
                 newRejected=sum(sid in added for sid, _ in rejected),
                 newPendingLinks=sum(r["tile"] in added for r in audit["pending"]), missingSupport=missing,
                 batches=len(receipt["history"]), replans=len(plan.get("repairs", [])), sources=sources,
                 outsideOwners=sorted({r["owner"] for r in audit["pending"] if r["reason"] == "owner-outside-world"}))
    atomic(root/"assembly.json", seal(dict(kind="regional-expansion-assembly", schemaVersion=1,
                                          worldRevision=world["revision"], certificate=certificate,
                                          indexRevision=index["revision"], **audit)))
