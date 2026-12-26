"""Attach approved owner layers to the visual export of a restored expansion."""
from collections import Counter, defaultdict

from regional_campaign import atomic, seal
from regional_props_mesh import write_preview
from regional_recovery_acceptance import verify as verify_catalog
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
    require(len(owners) == len(catalog["tiles"]) and {t["id"] for t in pe} == tiles.keys(),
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


def review_sources(root, index_folder, index, added):
    """A catalog hit is a lead for inspection, never an automatic color or license."""
    from regional_completion_sources import scan
    from regional_recovery_photos import inventory

    inventory_by_tile = inventory(index_folder, added)
    queue = [dict(id=sid, walls=sorted(wid for wid, w in walls.items() if not w["appearance"]))
             for sid, walls in sorted(inventory_by_tile.items()) if any(not w["appearance"] for w in walls.values())]
    gaps = seal(dict(kind="regional-source-queue", schemaVersion=1, index=index["revision"],
                     worldRevision=index["worldRevision"], reviewOnly=True, sectors=queue))
    folder = root/"sources"
    atomic(folder/"gaps.json", gaps)
    scan(gaps, [r["id"] for r in queue], folder, 12)
    return dict(pendingFronts=sum(len(r["walls"]) for r in queue), queriedOwners=len(queue),
                providers=read(folder/"summary.json")["providers"])


def deliver(root, world, certificate, report, props, added, index_folder, index, receipt):
    pe_path = root/"pe.json"
    visual = read(pe_path)
    visual.pop("revision")
    audit = attach(root, world, certificate, report, visual["tiles"], props)
    visual["approvedRevision"] = audit["approvedRevision"]
    atomic(pe_path, seal(visual))
    sources = review_sources(root, index_folder, index, added)
    added_rows = [t for t in report["sectors"] if t["id"] in added]
    audit.update(added=sorted(added), newRejected=sum(len(t["rejected"]) for t in added_rows),
                 batches=len(receipt["history"]), sources=sources,
                 outsideOwners=sorted({r["owner"] for r in audit["pending"] if r["reason"] == "owner-outside-world"}))
    atomic(root/"assembly.json", seal(dict(kind="regional-expansion-assembly", schemaVersion=1,
                                          worldRevision=world["revision"], certificate=certificate,
                                          indexRevision=index["revision"], **audit)))
