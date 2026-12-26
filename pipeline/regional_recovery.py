"""Build additive, revision-bound review assets for a certified expansion."""
from collections import Counter

import numpy as np
import shapely as sh
from shapely.geometry import shape

import config
from regional_campaign import atomic, seal
from regional_campaign_delivery import inventory
from regional_recovery_acceptance import export as approve
from regional_recovery_support import context, owners, supported_solid
from regional_props_mesh import write_preview
from regional_recovery_geometry import matches, validate_solid
from regional_recovery_props import review, tree_links
from regional_seams import primitives
from regional_urban import write_glb
from regional_world import digest, glb_json, read, require


def checked(city, source):
    path = city/source["path"]
    require(digest(path.read_bytes()) == source["sha256"], "Damaged recovery source")
    return read(path)


def sources(city, tiles, world):
    models, buildings, props = {}, {}, {}
    accepted = {bid for t in world["tiles"] for bid in t["buildingIds"]}
    scope = set(tiles)
    for tile in tiles.values():
        scope.update(ref["tile"] for ref in tile["buildingDependencies"])
    # A rejected building has no mesh dependency. Include any adjacent footprint
    # package that could veto a repair across its owner's boundary.
    regions = sorted(world["regions"], key=lambda r: not tiles.keys().intersection(r["tileIds"]))
    for region in regions:
        if not scope & set(region["tileIds"]):
            continue
        for feature in checked(city, region["footprints"])["features"]:
            bid, info = feature["id"], feature["properties"]
            polygon = shape(feature["geometry"])
            require(info["id"] == bid, "Invalid footprint ID")
            if info["owner"] in tiles and bid not in accepted and polygon.is_valid and not polygon.is_empty:
                scope.update(owners(polygon))
            if bid in models:
                prior, geometry = models[bid]
                require(prior["owner"] == info["owner"] and geometry.equals(polygon),
                        "Conflicting footprint evidence")
            if bid not in models or info["owner"] in region["tileIds"]:
                models[bid] = info, polygon
    seen, instances = set(), set()
    for sid, tile in tiles.items():
        meta = tile["metadata"]
        rows = checked(city, meta["urban"])["ownedBuildings"]
        require(sorted(b["id"] for b in rows if b["status"] == "mesh") == sorted(tile["buildingIds"]),
                "Unexpected mesh ownership")
        buildings[sid] = []
        for building in rows:
            bid = building["id"]
            require(bid not in seen and bid in models and models[bid][0]["owner"] == building["owner"] == sid,
                    "Inconsistent recovery ownership")
            seen.add(bid)
            if building["status"] != "mesh":
                require(building["status"] == "rejected" and bid not in accepted, "Unsafe building recovery")
                buildings[sid].append(building)
        props[sid] = checked(city, meta["props"])["instances"]
        for item in props[sid]:
            require(item["id"] not in instances and item["owner"] == sid, "Invalid prop owner")
            instances.add(item["id"])
    return models, buildings, props


def shells(tile, rejected, models, spatial, keys, path, support):
    if not rejected:
        return []
    rows, parts = [], []
    for building in sorted(rejected, key=lambda b: b["id"]):
        bid = building["id"]
        info, polygon = models[bid]
        height = info.get("medianHeightM")
        neighbors = [models[keys[i]][1] for i in spatial.query(polygon) if keys[i] != bid]
        part, reason, evidence = supported_solid(polygon, height, tile["id"], neighbors, support)
        row = dict(id=bid, parcel=info["parcel"], areaM2=polygon.area, medianHeightM=height,
                   rejections=building.get("lodRejections", []), deferred=reason, support=evidence)
        if part:
            parts.append(dict(id=bid, **part))
            row.update(preview="estimated-flat-roof", triangles=len(part["f"]))
        rows.append(row)
    if parts:
        write_glb(path, parts)
        emitted = primitives(path.read_bytes())
        require(emitted.keys() == {p["id"] for p in parts}, "Incomplete recovery mesh")
        for row in rows:
            if row["id"] in emitted:
                validate_solid(*emitted[row["id"]], row["support"]["areaM2"])
    return rows


def generate(city, world, certificate, photos, out, assets=config.WEB_ASSETS_DIR, *, evidence=None):
    require(photos["worldRevision"] == world["revision"] and photos["kind"] == "regional-photo-recovery"
            and seal({k: v for k, v in photos.items() if k != "revision"}) == photos, "Invalid photo recovery")
    scope = {s["id"] for s in photos["sectors"]}
    tiles = {t["id"]: t for t in world["tiles"] if t["id"] in scope}
    require(scope and tiles.keys() == scope and len(scope) == len(photos["sectors"]), "Invalid recovery scope")
    models, rejected, props = sources(city, tiles, world)
    keys = sorted(models)
    spatial = sh.STRtree([models[k][1] for k in keys])
    trees = read(assets/"props.json")["trees"]
    links = tree_links([p for group in props.values() for p in group], trees,
                       np.mean(np.array(config.BBOX).reshape(2, 2), axis=0))
    out.mkdir()
    atomic(out/"photos.json", photos)
    support = context(city, world)
    sectors = []
    for sid, tile in sorted(tiles.items()):
        geometry, preview = out/(sid+"-supplement.glb"), out/(sid+"-props.glb")
        road = support(sid, building=False)["road"]
        buildings = shells(tile, rejected[sid], models, spatial, keys, geometry, support)
        updated, flagged = review(props[sid], trees, links, road)
        if any("preview" in r for r in flagged):
            write_preview(preview, updated)
            nodes = glb_json(preview.read_bytes()).get("nodes", [])
            require([n["name"] for n in nodes] == [i["id"] for i in updated], "Incomplete prop preview")
        sectors.append(dict(id=sid, origin=tile["origin"], accepted=len(tile["buildingIds"]),
                            instances=len(props[sid]), previewInstances=len(updated),
                            rejected=buildings, flagged=flagged,
                            supplement=geometry.name if geometry.exists() else None,
                            replaceProps=preview.name if preview.exists() else None))
    scoped = {bid for t in tiles.values() for bid in t["buildingIds"]}
    rejected_ids = {b["id"] for rows in rejected.values() for b in rows}
    bounds = [t["bounds"] for t in tiles.values()] + [models[k][1].bounds for k in sorted(rejected_ids)]
    overlaps = matches(assets, models, scoped | rejected_ids, bounds)
    occupied = {c["id"] for row in overlaps for c in row["candidates"] if c["interiorOverlap"]}
    pairs = []
    for row in overlaps:
        if row["proposedId"] in rejected_ids:
            row["proposedId"] = None
        if any(c["id"] in scoped for c in row["candidates"]):
            pairs.append(row)
    rows = [r for s in sectors for r in s["flagged"]]
    buildings = [b for s in sectors for b in s["rejected"]]
    totals = dict(rejected=len(buildings), estimated=sum("preview" in b for b in buildings),
                  flagged=len(rows), reasons=dict(Counter(r["reason"] for r in rows)),
                  propPreviews=sum("preview" in r for r in rows), overlapping=len(pairs),
                  withheld=sum(r.get("preview", {}).get("visible") is False for r in rows),
                  roadEncroachments=sum("roadEncroachmentM" in r for r in rows),
                  proposed=sum(bool(p["proposedId"]) for p in pairs),
                  measured=sum(len(s["recovered"]) for s in photos["sectors"]),
                  missing=sum(len(s["pending"]) for s in photos["sectors"]))
    inputs = {k: digest((assets/k).read_bytes()) for k in ("city.json", "city.b64.txt", "props.json")}
    approvals = approve(out, sectors, props, occupied, photos, evidence, certificate, inputs)
    report = seal(dict(kind="regional-recovery", schemaVersion=2, certificate=certificate, approvals=approvals,
                       worldRevision=world["revision"], reviewOnly=True, localInputs=inputs,
                       sectors=sectors, matches=pairs, totals=totals, files=inventory(out)))
    atomic(out/"recovery.json", report)
    return report
