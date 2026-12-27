"""Export a standalone visual and simulation bundle for a verified expansion."""
import argparse
from collections import Counter
import logging
import os
from pathlib import Path
import tempfile

from regional_archive import hash_file
from regional_campaign import atomic, seal
from regional_campaign_check import check_facades, coverage
from regional_campaign_delivery import inventory
from regional_campaign_history import resume
from regional_campaign_terrain import recover
from regional_campaign_products import integrate
from regional_campaign_photos import survey_gaps
from regional_expansion import validate_inputs
from regional_expansion_campaign import restore
import regional_facades
import regional_fronts
from regional_incremental import Generation
from regional_props_spatial import radius
from regional_world import read, require



def fidelity(tile, entry, facade, nav, blocked, recovered):
    """Keep missing evidence separate from a successful geometry validation."""
    sid = tile["id"]
    walls = facade["walls"]
    measured = sum(w["appearanceSource"] == "mapillary" for w in walls)
    require(measured == entry["measuredTints"] and len(walls)-measured == entry["missingPhotos"],
            f"Facade evidence mismatch in {sid}")
    source = tile["coverage"]
    usable = len(nav["triangles"])-len(blocked)
    counts = Counter(o["status"] for wall in walls for o in wall["openings"])
    gaps = []
    if not walls:
        gaps.append("no-indexed-fronts")
    if entry["missingPhotos"]:
        gaps.append("estimated-tints")
    if source["terrainKnown"] < source["terrainTotal"]:
        gaps.append("terrain-gaps")
    if recovered:
        gaps.append("accessibility-survey-unavailable")
    if not usable:
        gaps.append("no-usable-walk-mesh")
    return dict(id=sid, terrainKnown=source["terrainKnown"], terrainTotal=source["terrainTotal"],
                surfaces=source["surfaces"], buildings=entry["buildings"], fronts=len(walls),
                measuredTints=measured, estimatedTints=entry["missingPhotos"],
                measuredFraction=measured/len(walls) if walls else None, openings=counts,
                maxPlaneErrorM=max((w["planeErrorM"] for w in walls), default=None),
                walkableTriangles=usable, blockedTriangles=len(blocked),
                navigationSource="archived-sidewalk" if recovered else "native",
                surveyStatus=nav.get("surveyStatus", "unavailable"), review=gaps)


def asset(source, out, descriptor, prefix=""):
    name = prefix + descriptor["path"]
    src, dest = source/descriptor["path"], out/name
    require(not Path(name).is_absolute() and ".." not in Path(name).parts, "Invalid integration asset")
    if not dest.exists():
        dest.parent.mkdir(exist_ok=True, parents=True)
        require(src.stat().st_size == descriptor["bytes"] and hash_file(src) == descriptor["sha256"],
                f"Asset mismatch for {name}")
        # Both locations are private to this build and share the destination filesystem.
        dest.hardlink_to(src)
    return dict(descriptor, path=name)


def export(world, city, out, index, preview, preview_dir, props, graph, legacy):
    """All descriptors are relative to the same integration root."""
    tiles = {t["id"]: t for t in world["tiles"]}
    check_facades(preview["tiles"], index, set(tiles))
    require(preview["indexRevision"] == index["revision"] and
            preview["worldRevision"] == index["worldRevision"] == world["revision"], "Mixed export revisions")
    fronts = {t["id"]: t for t in index["tiles"]}
    walls = {t["id"]: t for t in preview["tiles"]}
    models = regional_facades.owned(world, city)
    common = dict(schemaVersion=1, worldRevision=world["revision"], indexRevision=index["revision"],
                  grid=world["grid"], verticalReference=world["verticalReference"], inspectionOnly=True)
    pe, ge, quality = [], [], []
    atomic(out/"network.json", graph)
    patches = recover(city, tiles, out)
    for sid, tile in sorted(tiles.items()):
        local = dict(id=sid, origin=tile["origin"], bounds=tile["bounds"])
        layers = {key: asset(city, out, desc) for key, desc in tile["assets"].items()
                  if key != "terrain" or sid not in patches}
        if sid in patches:
            layers["terrain"] = patches[sid]
        lods = {key: asset(preview_dir, out, desc, "facades/") for key, desc in walls[sid]["lods"].items()}
        for dep in tile["buildingDependencies"]:
            require(set(dep["ids"]) <= set(tiles[dep["tile"]]["buildingIds"]), "Missing dependency owner")
        pe.append(dict(local, assets=layers, dependencies=tile["buildingDependencies"], facadeLods=lods,
                       details=f"facades/{sid}.json"))
        atomic(out/"facades"/(sid+".json"), dict(local, walls=walls[sid]["walls"]))
        nav = props[sid]["pedestrianNavigation"]
        blocked = graph["blockedTriangles"].get(sid, [])
        quality.append(fidelity(tile, fronts[sid], walls[sid], nav, blocked, sid in legacy))
        row = quality[-1]
        row["terrainInterpolated"] = len(patches.get(sid, {}).get("interpolatedXY", []))
        row["terrainUnresolved"] = row["terrainTotal"]-row["terrainKnown"]-row["terrainInterpolated"]
        if row["terrainInterpolated"]:
            row["review"].append("interpolated-terrain")
            if not row["terrainUnresolved"]:
                row["review"].remove("terrain-gaps")
        # Preserve globally unique ownership. Neighbors load these shapes by dependency ID.
        buildings = [dict(id=bid, footprint=models[bid][1].__geo_interface__,
                          heightM=models[bid][0].get("heightM")) for bid in tile["buildingIds"]]
        obstacles = [dict(id=item["id"], kind=item["kind"], position=item["worldPosition"],
                          radiusM=radius(item)) for item in props[sid]["instances"]]
        atomic(out/"simulation"/(sid+".json"), dict(local, buildings=buildings, obstacles=obstacles,
               pedestrianNavigation={k: v for k, v in nav.items() if k != "portals"}, blockedTriangles=blocked))
        ge.append(dict(local, terrain=layers["terrain"], streets=layers["streets"],
                       dependencies=tile["buildingDependencies"], data=f"simulation/{sid}.json"))
    atomic(out/"pe.json", seal(dict(common, kind="regional-render-input", axes=preview["axes"], tiles=pe)))
    atomic(out/"ge.json", seal(dict(common, kind="regional-simulation-input", network="network.json",
                                    footprintCoordinates="world-xy-metres", navigationCoordinates="local-xy-mm",
                                    tiles=ge)))
    issues = Counter(item for t in quality for item in t["review"])
    result = seal(dict(common, kind="regional-sector-quality", tiles=quality, reviewCounts=issues,
                       navigation=graph["stats"], recovered=len(legacy), fronts=index["totals"]))
    atomic(out/"quality.json", result)
    return result


def verify(out, expected):
    manifest = read(out/"integration.json")
    require(seal({k: v for k, v in manifest.items() if k != "revision"}) == manifest
            and manifest["revision"] == expected, "Integration revision differs")
    files = inventory(out)
    files.pop("integration.json")
    require(files == manifest["files"], "Damaged integration package")
    for name in ("pe", "ge", "quality"):
        layer = read(out/(name+".json"))
        require(layer["worldRevision"] == manifest["worldRevision"]
                and layer["indexRevision"] == manifest["indexRevision"]
                and [t["id"] for t in layer["tiles"]] == manifest["sectors"], "Mixed integration coverage")


def build(bundle, certificate, destination, limit, owners, token, history=None, *, recover_added=False,
          products=None, reuse=None, source=None):
    require(0 <= limit <= 100 and 0 <= owners <= 256, "Invalid survey limits")
    require(not destination.exists(), "Use a new destination")
    destination.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        work = Path(tmp)
        seed, plan, receipt = restore(bundle, work/"world", certificate)
        seed = resume(seed, history, certificate, work)
        world = read(seed.world/"world.json")
        added = {sid for row in receipt["history"] for sid in row["added"]}
        coverage(world, added)
        ids = sorted(t["id"] for t in world["tiles"])
        auto = bool(plan["request"].get("targetTotal"))
        scope = added if recover_added else set(ids)
        if auto and not recover_added:
            scope = added | set(plan["request"]["priorOwners"])
        observations, camera = survey_gaps(seed.world, world, seed.index.parent, read(seed.observations),
                                           scope, limit, owners, token,
                                           recovery=recover_added or auto, adaptive=auto, revisit_pass=auto)
        out = work/"delivery"
        atomic(out/"observations.json", observations)
        generation = Generation(work/"cache", seed.reuse)
        index, _ = regional_fronts.build(seed.world, seed.revision, work/"front-cache", work/"index",
                                         observations, generation=generation)
        validate_inputs(world, index, observations, seed.revision)
        camera["measuredAfter"] = index["totals"]["measuredTints"]
        tiles_bounds = {t["id"]: t["bounds"] for t in world["tiles"]}
        reports = {t["tile"]: t for t in observations["tiles"]}
        for entry in index["tiles"]:
            stats = reports.get(entry["id"], {})
            if entry["missingPhotos"] and stats.get("targetedPass") and not stats.get("newSegments"):
                camera["complementary"].append(dict(id=entry["id"], bounds=tiles_bounds[entry["id"]],
                    missing=entry["missingPhotos"], attempts=stats["targetedPass"],
                    reason="no-new-measurements" if stats["analyzed"] else "no-usable-views"))
        atomic(out/"survey.json", camera)
        old = {e["id"]: e for e in read(seed.index)["tiles"]}
        require(all(e["fronts"] == old[e["id"]]["fronts"] and e["measuredTints"] >= old[e["id"]]["measuredTints"]
                    for e in index["tiles"]), "Front coverage regression")
        from regional_recovery import generate
        from regional_recovery_photos import changes, inventory as photo_inventory
        after = photo_inventory(work/"index", set(ids))
        # Revisit cameras only within the selected scope. Derive the visual catalog
        # from the entire restored world so that new neighbors can unblock old assets.
        delta = changes(photo_inventory(seed.index.parent, set(ids)), after, camera)
        recovery = generate(seed.world, world, certificate, delta, out/"recovery", evidence=observations)
        added_walls = {sid: after[sid] for sid in added}
        del after, delta
        preview, props, graph, legacy = integrate(
            seed.world, world, work/"index", work, products or work/"products", certificate,
            reuse=reuse, source=source, seed=seed.reuse)
        report = export(world, seed.world, out, index, preview, work/"preview", props, graph, legacy)
        from regional_campaign_assembly import deliver
        deliver(out, world, certificate, recovery, props, added, added_walls, index, receipt, plan, observations)
        manifest = seal(dict(kind="regional-integration", schemaVersion=1, certificate=certificate,
                             worldRevision=seed.revision, indexRevision=index["revision"], sectors=ids,
                             files=inventory(out)))
        atomic(out/"integration.json", manifest)
        verify(out, manifest["revision"])
        logging.info("Verified %d sectors at %s. Review %s", len(ids), manifest["revision"], report["reviewCounts"])
        out.rename(destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("checkpoint", "out"):
        parser.add_argument("--"+flag, type=Path, required=True)
    parser.add_argument("--products", type=Path)
    parser.add_argument("--reuse", type=Path)
    parser.add_argument("--source-certificate")
    parser.add_argument("--history", type=Path)
    parser.add_argument("--certificate", required=True)
    parser.add_argument("--photo-limit", type=int, default=0)
    parser.add_argument("--owners", type=int, default=0)
    parser.add_argument("--recover-added", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    build(args.checkpoint, args.certificate, args.out.resolve(), args.photo_limit, args.owners,
          os.environ.pop("MAPILLARY_ACCESS_TOKEN", None), args.history, recover_added=args.recover_added,
          products=args.products, reuse=args.reuse, source=args.source_certificate)
