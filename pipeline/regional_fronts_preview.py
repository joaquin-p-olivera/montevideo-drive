"""Generate detached PBR fronts from the index, optionally using current municipal hints."""
import argparse
from collections import Counter
import logging
from pathlib import Path
import tempfile

import numpy as np

import facade_photos
import regional_archive
import regional_completion as completion
from regional_completion import common_heights
import regional_facades
import regional_mapillary
import regional_neighborhoods as neighborhoods
import regional_pbr
import regional_pbr_context as context
import regional_pbr_details as details
import regional_pbr_utilities as utilities
from regional_fronts import compatible_geometry
from regional_world import GRID, VERTICAL, digest, encoded, read, require


def modules(row, origin, building, estimates=None):
    record, polygon = building
    bid, fronts = row["id"], row["fronts"]
    segments = {regional_mapillary.wall_key(bid, s): s[1:] for s in facade_photos.walls([polygon])}
    heights = common_heights(fronts)
    walls = []
    # Prefer a long front for the only inferred entry. Keep garage and door candidates
    # from independent views ahead of any automatic infill.
    entered = any(c["kind"] == "door" for f in fronts for c in f.get("candidates", []))
    for front in sorted(fronts, key=lambda f: (-np.linalg.norm(np.subtract(*f["endpoints"])), f["wallId"])):
        wid = front["wallId"]
        require(wid in segments and wid not in regional_pbr.EXCLUDED, "Unmatched wall")
        info = regional_facades.describe(dict(record, heightM=heights[wid]))
        appearance = front.get("appearance", {"estimatedMaterial": info["material"],
                                               "tintSRGB": info["colorSRGB"], "confidence": "procedural"})
        source = {**front, **appearance, "buildingId": bid, "openings": front.get("candidates", [])}
        item = regional_pbr.module(source, segments[wid], origin, front["baseM"], info, not entered)
        require(item["reverseAlong"] == front["reverseAlong"], "Mismatched orientation")
        item["appearanceSource"] = "mapillary" if "appearance" in front else "procedural"
        if estimates is not None and "appearance" not in front:
            estimate = estimates[wid]
            # Preserve the original one-entry policy and all measured candidates.
            entrance = any(o["kind"] == "door" for o in item["openings"])
            if not front.get("candidates"):
                item["openings"] = completion.openings(estimate["layout"], *item["sizeM"], entrance)
            item.update(material=estimate["material"], tintSRGB=estimate["tintSRGB"],
                        estimate={k: estimate[k] for k in ("basis", "references", "layout")})
        item["planeErrorM"] = front["planeErrorM"]
        entered |= any(o["kind"] == "door" for o in item["openings"])
        walls.append(item)
    return walls


def prepare(tiles, buildings, municipal, plans=None):
    hints = {}
    if municipal:
        parcels = {k: str(r["parcel"]) if r["parcel"] else None for k, (r, _) in buildings.items()}
        hints = context.resolve([w for t in tiles for w in t["walls"]], parcels, *context.acquire(tiles))
    stats = Counter()
    for tile in tiles:
        groups = {}
        for wall in tile["walls"]:
            groups.setdefault(wall["buildingId"], []).append(wall)
        for bid, walls in groups.items():
            row = hints.get(bid, {})
            plan = plans[bid] if plans is not None else None
            treatment = neighborhoods.TREATMENTS[plan["typology"]] if plan else None
            if plan:
                stats["typology-"+plan["typology"]] += 1
            stats["buildings"] += 1
            stats["municipalEntries"] += details.relocate(walls, row.get("access"))
            shop = next((w for w in walls if w["sizeM"][1] > 3.3 and any(
                o["kind"] == "window" and o["status"] == "procedural" and o["rectM"][1] < 1.
                for o in w["openings"])), None) if row.get("commercePermit") else None
            for wall in walls:
                zone = "neutral" if treatment else details.ZONES.get(tile["id"], "neutral")
                details.decorate(wall, zone, wall is shop, treatment=treatment)
                if plan:
                    wall["architecture"].update(plan)
                finish = utilities.fit(wall, [], wall is walls[0], details.fraction)
                finish["weathering"] = {"wear": round(.20+.65*details.fraction(bid, "age"), 3),
                                        "baseSource": "procedural"}
                wall["finish"] = finish
                stats["walls"] += 1
                stats[wall["appearanceSource"]+"Tint"] += 1
                for o in wall["openings"]:
                    stats[o["status"]+"-"+o["kind"]] += 1
                    if "inset" in o:
                        stats["inset-"+o["inset"]] += 1
                    if "feature" in o:
                        stats["procedural-"+o["feature"]] += 1
    return dict(stats)


def sources(folder, index, buildings, requested, limit, estimates):
    layer = completion.manifest(estimates, index) if estimates else None
    entries = {t["id"]: t for t in index["tiles"]}
    if not requested:
        ranked = sorted(entries.values(), key=lambda t: (-t["missingPhotos"], t["id"]))
        requested = [t["id"] for t in ranked if t["fronts"] and t["id"] not in regional_mapillary.PILOT][:2]
    require(requested and len(set(requested)) == len(requested) and set(requested) <= entries.keys(),
            "Choose unique, indexed tiles")
    require(limit is None or limit > 0, "Invalid building limit")
    selected = []
    for sid in requested:
        path = folder/(sid+".json")
        require(digest(path.read_bytes()) == entries[sid]["sha256"], "Damaged front index")
        data = read(path)
        require(data["id"] == sid, "Wrong owner tile")
        values = completion.estimates_for(estimates, layer, data) if layer else None
        rows = [r for r in data.pop("buildings") if r["fronts"]][:limit]
        require(all(buildings[r["id"]][0]["owner"] == sid for r in rows), "Wrong building owner")
        selected.append((data, rows, values))
    require(any(rows for _, rows, _ in selected), "No supported fronts")
    return selected


def assemble(data, rows, values, buildings):
    walls = [wall for row in rows for wall in modules(row, data["origin"], buildings[row["id"]], values)]
    return dict(data, walls=walls)


def select(folder, index, buildings, requested, limit, estimates=None):
    return [assemble(*source, buildings)
            for source in sources(folder, index, buildings, requested, limit, estimates)]


def export_cached(dest, selected, buildings, plans, generation):
    stats = Counter()
    products = []

    def render(data, rows, values):
        tile = assemble(data, rows, values, buildings)
        counts = prepare([tile], buildings, False, plans)
        return dict(stats=counts, tile=regional_pbr.export_tile(dest, tile, tile["walls"]))

    for data, rows, values in selected:
        # Key the original measurements and polygons. Derived floating-point
        # normals can differ by one ULP across runners for identical inputs.
        ids = [r["id"] for r in rows]
        owners = [(buildings[bid][0], digest(buildings[bid][1].wkb)) for bid in ids]
        assignments = {bid: plans[bid] for bid in ids} if plans else {}
        keys = dict(fronts=digest(encoded([data, rows])), owners=digest(encoded(owners)),
                    finishes=digest(encoded(values)), assignments=digest(encoded(assignments)))
        product = generation.resolve("meshes", data["id"], keys,
                                     lambda: render(data, rows, values), meshes=dest)
        stats.update(product["stats"])
        products.append(product["tile"])
    return dict(stats), products


def preview(root, revision, folder, out, requested=None, limit=None, municipal=False, estimates=None,
            architecture=None, *, generation=None):
    require(not out.exists(), "Use a new output directory")
    regional_archive.verify_world(root, revision)
    index = read(folder/"index.json")
    context.verify(index, "regional-front-index")
    require(index["worldRevision"] == revision and compatible_geometry(index["recipe"]), "Stale front index")
    buildings = regional_facades.owned(read(root/"world.json"), root)
    report = neighborhoods.checked(architecture, index) if architecture else None
    plans = report["buildings"] if report else None
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        dest = Path(tmp)/"preview"
        dest.mkdir()
        if generation:
            require(not municipal, "Live permit hints cannot use a cached preview")
            selected = sources(folder, index, buildings, requested, limit, estimates)
            stats, products = export_cached(dest, selected, buildings, plans, generation)
        else:
            tiles = select(folder, index, buildings, requested, limit, estimates)
            stats = prepare(tiles, buildings, municipal, plans)
            products = [regional_pbr.export_tile(dest, t, t["walls"]) for t in tiles]
        result = {"kind": "regional-front-preview", "schemaVersion": 1, "worldRevision": revision,
                  "crs": GRID["crs"], "verticalReference": VERTICAL, "axes": ["east", "up", "south"],
                  "indexRevision": index["revision"], "municipal": municipal,
                  "inspectionOnly": True, "stats": stats,
                  "tiles": products}
        if report:
            result["architectureRevision"] = report["revision"]
        if estimates:
            result["completionRevision"] = completion.manifest(estimates, index)["revision"]
        result["revision"] = digest(encoded(result))
        (dest/"facades.json").write_bytes(encoded(result))
        dest.rename(out)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("world", "index", "out"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--estimates", type=Path, help="Matching detached procedural layer")
    parser.add_argument("--architecture", type=Path, help="Matching neighborhood architecture report")
    parser.add_argument("--tile", action="append")
    parser.add_argument("--limit", type=int, help="Maximum owner buildings per sector")
    parser.add_argument("--municipal", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    result = preview(args.world, args.revision, args.index, args.out, args.tile, args.limit, args.municipal,
                     args.estimates, args.architecture)
    logging.info("Preview %s: %s", [t["id"] for t in result["tiles"]], result["stats"])
