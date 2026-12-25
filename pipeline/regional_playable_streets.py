"""Plan road-visible fronts across a sealed integration and stream measured details by owner."""
import argparse
import gzip
import logging
from pathlib import Path
import shutil

import numpy as np
from scipy.ndimage import binary_erosion
from scipy.spatial import cKDTree
import shapely as geo
from shapely.geometry import shape

from regional_campaign import atomic, seal
from regional_playable import binary, clip, extract
from regional_reconstruction_package import verified
from regional_reconstruction_stream import catalog, checked
from regional_seams import primitives
from regional_world import digest, encoded, read, require

LIMIT = 384*1024
RADIUS = 35
ATTRIBUTION = ["Intendencia de Montevideo, © OpenStreetMap contributors, ODbL https://www.openstreetmap.org/copyright",
               "Mapillary contributors, CC BY-SA 4.0"]


def road_samples(blob, origin):
    """Require room around each eye position on actual road triangles, never sidewalk paint."""
    mesh = primitives(blob)
    if "road" not in mesh:
        return np.empty((0, 2))
    coords = np.indices((256, 256)).reshape(2, -1).T+.5
    probes = geo.points(coords)
    mask = np.zeros(len(coords), bool)
    for name in ("road", "sidewalk"):
        if name not in mesh:
            continue
        v, f = mesh[name]
        triangles = geo.polygons((v[:, [0, 2]]*[1., -1.])[f])
        tree = geo.STRtree(triangles[geo.area(triangles) > .00001])
        hits, _ = tree.query(probes, predicate="intersects")
        mask[hits] = name == "road"
    # Keep samples four metres apart. Suppress clipping-edge slivers.
    clear = binary_erosion(mask.reshape(256, 256), structure=np.ones((5, 5), bool))
    return np.argwhere(clear[2::4, 2::4])*4+2.5+origin[:2]


def visible(wall, origin, roads, obstacles):
    """Check oblique and frontal views of a wall using the full city footprint index."""
    right = np.asarray(wall["right"])[[0, 2]]*[1., -1.]
    normal = np.array([right[1], -right[0]])
    width = wall["sizeM"][0]
    start = origin[:2]+np.asarray(wall["baseLocal"])[[0, 2]]*[1., -1.]
    center = start+right*width/2
    eyes = roads.data[roads.query_ball_point(center, RADIUS)]
    delta = eyes-center
    distances = np.linalg.norm(delta, axis=1)
    facing = delta @ normal / np.maximum(distances, .001)
    indices = np.flatnonzero((distances >= 3) & (facing >= .45))
    if len(indices) < 2:
        return None
    # Bound the visibility test per wall before querying the expensive spatial index.
    order = indices[np.lexsort((eyes[indices, 1], eyes[indices, 0], distances[indices]/facing[indices]))[:16]]
    targets = start+np.array([.2, .5, .8])[:, None]*width*right+normal*.06
    paths = geo.linestrings(np.stack([np.repeat(eyes[order], 3, axis=0), np.tile(targets, (len(order), 1))], axis=1))
    clear = np.ones(len(paths), bool)
    clear[obstacles.query(paths, predicate="intersects")[0]] = False
    views = order[clear.reshape(-1, 3).sum(axis=1) >= 2]
    if len(views) < 2:
        return None
    best = views[0]
    baseline = np.linalg.norm(eyes[views]-eyes[best], axis=1)
    if baseline.max() < 4:
        return None
    return dict(distanceM=round(float(distances[best]), 2), facing=round(float(facing[best]), 3),
                clearSamples=len(views), eyesXY=eyes[[best, views[baseline.argmax()]]].tolist(),
                score=round(float(min(width, 15)*facing[best]/distances[best]*min(len(views), 6)), 5))


def ranked(walls, tile, roads, obstacles):
    rows = []
    for wall in walls:
        sight = visible(wall, tile["origin"], roads, obstacles)
        if sight:
            rows.append(dict(wall=wall["wallId"], building=wall["buildingId"], source=wall["appearanceSource"],
                             confidence=wall["confidence"], **sight))
    return sorted(rows, key=lambda r: (-r["score"], r["wall"]))


def measured_layer(tile, rows, walls, near, buildings, budget):
    """Rebuild only affected shells. Atomically admit the entire replacement or retain its base."""
    by_id = {w["wallId"]: w for w in walls}
    require(len(walls) == len(by_id), "Duplicate wall")
    candidates = [r for r in rows if r["source"] == "mapillary" and r["confidence"] in ("higher", "limited")]
    candidates.sort(key=lambda r: r["confidence"] != "higher")
    if not candidates:
        return None
    meshes = primitives(buildings)
    pieces, shells = {}, {}
    for row in candidates:
        owner, key = row["building"], row["wall"]
        require(owner in meshes and owner in tile["buildingIds"], "Unknown building")
        wall = by_id[key]
        vertices, faces = meshes[owner]
        original = shells[owner] if owner in shells else vertices[faces]
        cut = clip(original, wall)
        if not len(cut) or np.array_equal(cut, original):
            row["hold"] = "shell"
            continue
        spans = wall["ranges"]["near"]
        if sum(r["count"] for r in spans)*32 > budget:
            row["hold"] = "budget"
            continue
        parts = extract(near, {key: spans}, [key])
        require(parts, "Missing near geometry")
        prior = pieces.get(owner, {}).get("parts", [])
        candidate = dict(id=owner, shell=binary(cut.astype("<f4").tobytes()), parts=prior+parts)
        layer = dict(id=tile["id"], origin=tile["origin"], buildingsSha256=tile["assets"]["buildings"]["sha256"],
                     buildings=list({**pieces, owner: candidate}.values()))
        if len(encoded(layer)) > budget:
            row["hold"] = "budget"
            continue
        pieces[owner] = candidate
        shells[owner] = cut
        row["selected"] = True
        if len(pieces) == 12:
            break
    if not pieces:
        return None
    return dict(id=tile["id"], origin=tile["origin"], buildingsSha256=tile["assets"]["buildings"]["sha256"],
                buildings=list(pieces.values()))


def build(root, revision, out, corridor, budget=LIMIT, with_base=False):
    manifest = verified(root/"integration.json", revision)
    require(manifest["kind"] == "regional-integration" and 0 < budget <= LIMIT, "Invalid street export")
    world, paths, pe = catalog(root, manifest)
    tiles = {t["id"]: t for t in world["tiles"]}
    public = read(corridor/"world.json")
    demo = {t["id"]: t for t in public["tiles"]}
    samples, footprints, seen = [], [], set()

    def asset(ref):
        require(manifest["files"][ref["path"]] == ref["sha256"], "Different asset digest")
        return checked(root, manifest, ref["path"]).read_bytes()

    for tile in pe["tiles"]:
        key = tile["id"]
        sim = read(checked(root, manifest, "simulation/"+key+".json"))
        footprints.extend(shape(b["footprint"]) for b in sim["buildings"])
        samples.append(road_samples(asset(tile["assets"]["streets"]), tile["origin"]))
    roads = cKDTree(np.vstack(samples))
    obstacles = geo.STRtree(footprints)
    logging.info("Indexed %d road samples and %d buildings", roads.n, len(footprints))
    out.mkdir()
    dest = out/"streets"
    dest.mkdir()
    summaries, descriptors = [], []
    for tile in pe["tiles"]:
        key = tile["id"]
        name = tile["details"]
        require(name == "facades/"+key+".json", "Invalid ownership path")
        details = read(checked(root, manifest, name))
        walls = details["walls"]
        ids = {w["wallId"] for w in walls}
        require(details["id"] == key and details["origin"] == tile["origin"] and len(ids) == len(walls)
                and not ids.intersection(seen), "Mixed or repeated facade data")
        seen.update(ids)
        rows = ranked(walls, tile, roads, obstacles)
        selected = []
        if any(r["source"] == "mapillary" for r in rows):
            layer = measured_layer(tiles[key], rows, walls, asset(tile["facadeLods"]["near"]),
                                   asset(tile["assets"]["buildings"]), budget)
            if layer:
                data = encoded(layer)
                sha = digest(data)
                (dest/(sha+".json.gz")).write_bytes(gzip.compress(data, mtime=0))
                selected = [r for r in rows if r.get("selected")]
                descriptors.append(dict(id=key, sha256=sha, bytes=len(data), walls=len(selected),
                                        buildings=len(layer["buildings"]), higher=sum(r["confidence"] == "higher"
                                                                                   for r in selected)))
        targets = [r for r in rows if r["source"] == "procedural"]
        summaries.append(dict(id=key, total=len(walls), visible=len(rows), measured=sum(
            r["source"] == "mapillary" for r in rows), delivered=len(selected), targets=len(targets),
            priority=sum(r["score"] for r in targets[:8])))
        atomic(out/"visibility"/(key+".json"), seal(dict(sector=key, revisionSource=revision, rows=rows)))
    totals = {field: sum(r[field] for r in summaries) for field in ("total", "visible", "measured", "delivered", "targets")}
    ordered = [r["id"] for r in sorted(summaries, key=lambda row: (-row["priority"], row["id"])) if r["targets"]]
    batches = [ordered[i:i+8] for i in range(0, len(ordered), 8)]
    if len(batches) >= 2 and len(batches[-1]) == 1:
        batches[-1].insert(0, batches[-2].pop())
    report = seal(dict(kind="street-visibility", integration=revision, samples=roads.n, sectors=summaries,
                       batches=batches, totals=totals, packedSectors=len(descriptors),
                       buildings=sum(r["buildings"] for r in descriptors), higher=sum(r["higher"] for r in descriptors),
                       peakBytes=max((r["bytes"] for r in descriptors), default=0)))
    atomic(out/"report.json", report)
    atomic(out/"world.json", world)
    if with_base:
        # Recovered terrain can have a different integration path. The runtime
        # uses content addresses for every layer, including recovered assets.
        (out/"assets").mkdir()
        for alias, path in paths.items():
            source = checked(root, manifest, path)
            require(alias == "assets/"+manifest["files"][path]+".glb", "Invalid world alias")
            shutil.copyfile(source, out/alias)
    for target, entries, folder in [(world, descriptors, dest), (public, [d for d in descriptors if d["id"] in demo], out/"sample")]:
        if target is public:
            for entry in entries:
                key = entry["id"]
                require(demo[key]["assets"]["buildings"] == tiles[key]["assets"]["buildings"]
                        and demo[key]["origin"] == tiles[key]["origin"], "Corridor building mismatch")
                folder.mkdir(exist_ok=True)
                name = entry["sha256"]+".json.gz"
                shutil.copyfile(dest/name, folder/name)
        index = dict(kind="regional-street-facades", schemaVersion=1, visualOnly=True, integration=revision,
                     catalog=target["revision"], attribution=ATTRIBUTION, tiles=entries)
        atomic(folder/"index.json", index)
        atomic(folder/"pin.json", dict(sha256=digest(encoded(index)), bytes=len(encoded(index))))
    logging.info("Street facade totals %s", totals)
    return report


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("root", "out", "corridor"):
        parser.add_argument("--"+flag, type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--with-base", action="store_true", help="Stage the verified world for the corridor loader")
    args = parser.parse_args()
    build(args.root, args.revision, args.out, args.corridor, with_base=args.with_base)
