"""Build one original regional package with inputs checked against a municipal snapshot."""
from concurrent.futures import ThreadPoolExecutor
import logging
from pathlib import Path
import tempfile
from urllib.request import build_opener

import lidar_catalog as lidar
import regional_area as area
import regional_municipal_sources as sources
import regional_orchestrator as builder
import regional_props as props
import regional_urban as urban
import regional_wfs as wfs
import regional_world as world
from regional_world import digest, encoded, index_of, require


def subset(snapshot, key, ids):
    selected = set(ids)
    rows = {}
    for fid, row in snapshot["layers"][key].items():
        direct = sorted(selected.intersection(row["direct"]))
        context = sorted(selected.intersection(row["context"]))
        if direct or context:
            rows[fid] = dict(row, direct=direct, context=context)
    return rows


def acquire(snapshot, ids, bounds, dest):
    """Compare the exact WFS rows passed to urban reconstruction, including optional layers."""
    dest.mkdir()
    coverage = sources.Coverage(ids)

    def layer(key):
        if key == "accessibility" and key not in snapshot["layers"]:
            # Never mix a live survey with a pre-survey checkpoint.
            return key, dict(source=sources.SOURCES[key], features=0, availability="unavailable")
        rows = sources.retry(sources.fetch, key, bounds) if key in sources.KEYLESS else sources.fetch(key, bounds)
        observed = dict(sources.records(key, rows, coverage))
        require(observed == subset(snapshot, key, ids), f"{key}: WFS changed since monitoring")
        if key == "containers":
            # GeoServer allocates a different synthetic ID on every read of this view.
            for row in rows:
                row["id"] = "container." + str(row["properties"]["GID"])
        source = sources.SOURCES[key]
        lidar.write_json(dest/(key+".geojson"), dict(
            type="FeatureCollection", crs=dict(type="name", properties=dict(name=lidar.CRS)),
            requestedBounds=list(bounds), source=source, availability="available",
            numberReturned=len(rows), features=rows))
        return key, dict(source=source, features=len(rows), availability="available")

    with ThreadPoolExecutor(max_workers=3) as pool:
        return dict(pool.map(layer, wfs.LAYERS))


def stage(snapshot, ids, catalog, cache):
    plan = lidar.source_plan(catalog, indices=map(index_of, ids))
    expected = subset(snapshot, "lidar", ids)
    require({s["id"] for s in plan["sources"]} == expected.keys()
            and all(t["status"] == "sources-planned" for t in plan["tiles"]), "LiDAR coverage changed")
    hashes = {}
    for sheet in plan["sources"]:
        sid = sheet["id"]
        record = expected[sid]
        require(sheet["url"].startswith("https://imnube.montevideo.gub.uy/share/s/")
                and digest(encoded(sheet["url"])) == record["link"]
                and digest(encoded(sheet["bounds"])) == record["geometry"], "LiDAR catalog changed")
        path = cache/sheet["filename"]
        # The cache lives only for this refresh and is shared across selected packages.
        sheet["cacheStatus"] = sources.retry(lidar.download, sheet, path, build_opener(sources.NoRedirect()).open)
        hashes[sid] = builder.file_hash(path)
        with path.open("rb") as stream:
            signature = digest(stream.read(375)) if snapshot["lidarMode"] == "header" else hashes[sid]
        require(signature == record["sha256"] and path.stat().st_size == record["bytes"],
                f"{sid}: LiDAR changed since monitoring")
    plan["cacheDirectory"] = str(cache.resolve())
    for tile in plan["tiles"]:
        tile["status"] = "inputs-staged"
    return plan, hashes


def reuse_urban(root, region, terrain, city, fetch):
    """Keep certified meshes for a prop-only change and regenerate canopy context."""
    areas, _, bounds = urban.load_areas(terrain)
    city.mkdir()
    original = world.read(root/region["sourceCatalog"]["path"])
    for tile in original["tiles"]:
        sid = tile["id"]
        require(builder.file_hash(terrain/sid/"terrain.glb") == tile["assets"]["terrain"]["sha256"],
                "Terrain drift during prop refresh, review LiDAR first")
        folder = city/sid
        folder.mkdir()
        for layer in ("buildings", "streets"):
            (folder/(layer+".glb")).symlink_to(root/tile["assets"][layer]["path"])
        (folder/"urban.json").symlink_to(root/tile["metadata"]["urban"]["path"])
    (city/"report.json").symlink_to(root/original["reports"]["urban"]["path"])
    (city/"footprints.geojson").symlink_to(root/original["footprints"]["path"])
    fetch(bounds, city/"wfs")
    urban.merge_context(areas, bounds, city/"context.laz")


def rebuild(snapshot, region, catalog, cache, target, roofer, *, reuse=None):
    ids = sorted(region["tileIds"])
    logging.info("Rebuilding %s with %d sectors", region["id"], len(ids))
    plan, hashes = stage(snapshot, ids, catalog, cache)
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        base = Path(tmp)
        terrain, city, objects = base/"area", base/"urban", base/"props"
        terrain_report = area.run(plan, cache, terrain, write_cloud=True)
        require(terrain_report["seams"] and all(s["passed"] for s in terrain_report["seams"]),
                "Terrain validation failed")
        def fetch(bounds, dest):
            return acquire(snapshot, ids, bounds, dest)

        if reuse is not None:
            reuse_urban(reuse, region, terrain, city, fetch)
        else:
            report = urban.run(terrain, city, roofer, 2, acquire=fetch)
            require(report["passed"], "Urban validation failed")
        require(props.run(terrain, city, objects)["passed"], "Prop validation failed")
        world.package(terrain, city, objects, target)
    builder.validate_package(target, {"indices": [index_of(t) for t in ids]})
    return hashes
