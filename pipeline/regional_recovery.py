"""Build additive, revision-bound review assets for a certified expansion."""
from collections import Counter

import numpy as np
import shapely as sh
from shapely.geometry import shape

import config
from regional_campaign import atomic, seal
from regional_campaign_delivery import inventory
from regional_campaign_navigation import projected
from regional_campaign_terrain import terrain_grid
from regional_props_mesh import write_preview
from regional_recovery_geometry import matches, solid, validate_solid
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
    for region in world["regions"]:
        if not tiles.keys() & set(region["tileIds"]):
            continue
        for feature in checked(city, region["footprints"])["features"]:
            bid, info = feature["id"], feature["properties"]
            polygon = shape(feature["geometry"])
            require(info["id"] == bid, "Invalid footprint ID")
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


def shells(city, tile, rejected, models, spatial, keys, path, streets):
    if not rejected:
        return []
    terrain = dict(meta=tile, h=terrain_grid(city, tile))
    rows, parts = [], []
    for building in sorted(rejected, key=lambda b: b["id"]):
        bid = building["id"]
        info, polygon = models[bid]
        height = info.get("medianHeightM")
        neighbors = [models[keys[i]][1] for i in spatial.query(polygon) if keys[i] != bid]
        neighbors.extend(streets)
        part, reason = solid(polygon, height, terrain, neighbors)
        row = dict(id=bid, parcel=info["parcel"], areaM2=polygon.area, medianHeightM=height,
                   rejections=building.get("lodRejections", []), deferred=reason)
        if part:
            parts.append(dict(id=bid, **part))
            row.update(preview="estimated-flat-roof", triangles=len(part["f"]))
        rows.append(row)
    if parts:
        write_glb(path, parts)
        emitted = primitives(path.read_bytes())
        require(emitted.keys() == {p["id"] for p in parts}, "Incomplete recovery mesh")
        for bid, (v, f) in emitted.items():
            validate_solid(v, f, models[bid][1].area)
    return rows


def generate(city, world, certificate, photos, out, assets=config.WEB_ASSETS_DIR):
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
    sectors = []
    for sid, tile in sorted(tiles.items()):
        geometry, preview = out/(sid+"-supplement.glb"), out/(sid+"-props.glb")
        source = tile["assets"]["streets"]
        data = (city/source["path"]).read_bytes()
        require(digest(data) == source["sha256"], "Damaged street mesh")
        layers = primitives(data)
        road = projected(layers.get("road"), tile["origin"])
        streets = [road]
        if rejected[sid]:
            streets.append(projected(layers.get("sidewalk"), tile["origin"]))
        buildings = shells(city, tile, rejected[sid], models, spatial, keys, geometry, streets)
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
    pairs = matches(assets, models, scoped, [t["bounds"] for t in tiles.values()])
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
    report = seal(dict(kind="regional-recovery", schemaVersion=1, certificate=certificate,
                       worldRevision=world["revision"], reviewOnly=True, localInputs=inputs,
                       sectors=sectors, matches=pairs, totals=totals, files=inventory(out)))
    atomic(out/"recovery.json", report)
    return report
