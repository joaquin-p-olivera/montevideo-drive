"""Plan road-visible fronts and deliver measured and estimated facades by owner."""
import argparse
from base64 import b64decode
from collections import Counter, defaultdict
import gzip
import logging
from pathlib import Path
import shutil

import numpy as np
from scipy.ndimage import binary_erosion
from scipy.spatial import cKDTree
import shapely as geo
from shapely.geometry import shape

import regional_playable_adaptive as adaptive
import regional_playable_architecture as architecture
import regional_playable_recovery as recovery
from regional_campaign import atomic, seal
from regional_playable import binary, clip, extract
from regional_pbr_glb import ROUGHNESS
from regional_playable_survey import completed_survey, apply_sector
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


def indexed(value):
    """Index exact 32-bit words (float coordinates or RGBA). Keep the smaller JSON representation."""
    words = np.frombuffer(b64decode(value), dtype="<u4")
    palette, indices = np.unique(words, return_inverse=True)
    if len(palette) > 65536:
        return value
    width = "u1" if len(palette) <= 256 else "<u2"
    pair = [binary(palette.tobytes()), binary(indices.astype(width).tobytes())]
    return pair if len(encoded(pair)) < len(encoded(value)) else value


def compact(part):
    return dict(part, position=indexed(part["position"]), color=indexed(part["color"]))


def shell_patch(mesh, cut):
    """Keep unchanged faces in the verified base draw. Match duplicates one for one."""
    vertices, faces = mesh
    original = vertices[faces].astype("<f4", copy=False)
    source = defaultdict(list)
    for i, triangle in enumerate(original):
        source[triangle.tobytes()].append(i)
    fragments = bytearray()
    for triangle in cut.astype("<f4", copy=False):
        key = triangle.tobytes()
        matches = source.get(key)
        if matches:
            matches.pop()
        else:
            fragments.extend(key)
    removed = sorted(i for indices in source.values() for i in indices)
    require(removed and len(original)-len(removed)+len(fragments)//36 == len(cut), "Unmatched shell patch")
    return dict(sourceTriangles=len(original), removed=removed, shell=indexed(binary(fragments)) if fragments else "")


def fit_fold(x, z, width):
    """Fit two connected vertical planes only at an existing mesh seam."""
    # A vertex shared by both strips marks the crease. Reject any plane
    # crossing that crease, even when its endpoints alone would fit.
    options = []
    for pivot in np.unique(x[(x > .1) & (x < width-.1)]):
        if np.any((x.min(axis=1) < pivot-.001) & (x.max(axis=1) > pivot+.001)):
            continue
        dx = x.ravel()-pivot
        basis = np.column_stack([np.ones_like(dx), np.minimum(dx, 0), np.maximum(dx, 0)])
        params, _, rank, _ = np.linalg.lstsq(basis, z.ravel(), rcond=None)
        depth, left, right = params
        error = float(np.max(abs(basis @ params-z.ravel())))
        if (rank == 3 and error <= .004 and max(abs(left), abs(right)) <= .02 and
                max(abs(depth), abs(depth-left*pivot), abs(depth+right*(width-pivot))) <= .025):
            options.append((error, [float(pivot), *params.tolist()]))
    if options:
        error, fold = min(options)
        return dict(fold=fold, errorM=error)


def recover_shell(triangles, wall, *, allow_fold=False):
    """Require nearly complete, non-overlapping backing before correcting depth."""
    base, right = np.asarray(wall["baseLocal"]), np.asarray(wall["right"])
    normal = np.cross(right, [0., 1., 0.])
    width, height = wall["sizeM"]
    relative = triangles-base
    x, y, z = relative @ right, relative[:, :, 1], relative @ normal
    mask = ((np.max(np.abs(z), axis=1) <= .025) & (np.ptp(y, axis=1) > .001)
            & (x.max(axis=1) > 0) & (x.min(axis=1) < width)
            & (y.max(axis=1) > 0) & (y.min(axis=1) < height))
    if not mask.any():
        return None
    projected = geo.polygons(np.stack([x[mask], y[mask]], axis=2))
    patches = geo.intersection(projected, geo.box(0, 0, width, height))
    area = geo.area(geo.union_all(patches))
    coverage = area/(width*height)
    if coverage < .99 or geo.area(patches).sum()-area > .001:
        return None
    slope, offset = np.polyfit(x[mask].ravel(), z[mask].ravel(), 1)
    error = float(np.max(np.abs(z[mask]-slope*x[mask]-offset)))
    if error > .004 or abs(slope) > .01 or max(abs(offset), abs(offset+slope*width)) > .025:
        fit = fit_fold(x[mask], z[mask], width) if allow_fold else None
        if not fit:
            return None
    else:
        fit = dict(offsetM=float(offset), slope=float(slope), errorM=error)
    # Translate the clipping window in depth only. Its horizontal and vertical
    # boundaries stay identical to those of the original facade.
    middle = (z[mask].max()+z[mask].min())/2
    if np.max(abs(z[mask]-middle)) > .015:
        return None
    fragments = clip(triangles[mask], dict(wall, baseLocal=base+middle*normal))
    cut = np.concatenate([triangles[~mask], fragments])
    fit["coverage"] = float(coverage)
    return (cut, fit) if len(cut) else None


def align(part, wall, fit):
    right = np.asarray(wall["right"])
    normal = np.cross(right, [0., 1., 0.])
    points = np.frombuffer(b64decode(part["position"]), "<f4").reshape(-1, 3)
    depth = fit["offsetM"]+fit["slope"]*((points-wall["baseLocal"]) @ right)
    adjusted = points+depth[:, None]*normal
    return dict(part, position=binary(adjusted.astype("<f4").tobytes()))


def paint(parts, measurement):
    """Use the GLB exporter's linear RGBA encoding. Leave opening geometry and colors alone."""
    tint = np.asarray(measurement["tintSRGB"])
    linear = np.where(tint <= .04045, tint/12.92, ((tint+.055)/1.055)**2.4)
    rgba = bytes([*np.rint(linear*255).astype(int), 255])
    material = measurement["estimatedMaterial"]
    masonry = [p for p in parts if p["material"] in ("brick", "concrete", "plaster")]
    require(len(masonry) == 1, "Ambiguous far surface")
    surface = masonry[0]
    surface.update(material=material, roughness=ROUGHNESS[material],
                   color=binary(rgba*(len(b64decode(surface["color"]))//4)))


def measured_layer(tile, rows, walls, near, buildings, budget, *, far, admitted=None):
    """Reserve the original near set, then spend the freed space on measured far meshes."""
    by_id = {w["wallId"]: w for w in walls}
    require(len(walls) == len(by_id), "Duplicate wall")
    candidates = [r for r in rows if r["source"] == "mapillary" and r["confidence"] in ("higher", "limited")]
    candidates.sort(key=lambda r: ("survey" in r, r["confidence"] != "higher"))
    if not candidates:
        return None
    meshes = primitives(buildings)
    pieces, shells = {}, {}
    header = dict(id=tile["id"], origin=tile["origin"], buildingsSha256=tile["assets"]["buildings"]["sha256"])
    empty = len(encoded(dict(header, buildings=[])))

    # Complete the original two passes before cutting recovered or newly
    # surveyed faces. A neighboring cut can otherwise change eligibility.
    for stage in ("near", "far", "repair", "survey"):
        lod, blob = ("near", near) if stage == "near" else ("far", far)
        if stage == "far":
            # Repack without rounding. Keep the 11.9 admission order and byte
            # accounting intact until all full-detail choices are frozen.
            for piece in pieces.values():
                piece.update(shell_patch(meshes[piece["id"]], shells[piece["id"]]))
                piece["parts"] = [compact(part) for part in piece["parts"]]
        sizes = {owner: len(encoded(piece)) for owner, piece in pieces.items()}
        # encoded() terminates each record with one newline. It costs exactly
        # the comma separating two buildings, except after the last record.
        used = empty - 1 + sum(sizes.values())
        for row in candidates:
            if row.get("selected"):
                continue
            if "survey" in row:
                if stage != "survey":
                    continue
            elif row.get("hold") == "shell":
                if stage != "repair":
                    continue
            elif stage in ("repair", "survey"):
                continue
            owner, key = row["building"], row["wall"]
            require(owner in meshes and owner in tile["buildingIds"], "Unknown building")
            wall = by_id[key]
            require(wall["buildingId"] == owner, "Different wall owner")
            vertices, faces = meshes[owner]
            original = shells[owner] if owner in shells else vertices[faces]
            cut = original if stage == "repair" else clip(original, wall)
            fit = None
            if not len(cut) or np.array_equal(cut, original):
                recovered = recover_shell(original, wall) if stage in ("repair", "survey") else None
                if recovered is None:
                    row["hold"] = "shell"
                    continue
                cut, fit = recovered
            spans = wall["ranges"][lod]
            if lod == "near" and sum(r["count"] for r in spans)*32 > budget:
                row["hold"] = "budget"
                continue
            parts = extract(blob, {key: spans}, [key])
            require(parts, "Missing facade geometry")
            if "survey" in row:
                paint(parts, row["survey"])
            if fit:
                parts = [align(part, wall, fit) for part in parts]
            if lod == "far":
                backing = shell_patch(meshes[owner], cut)
                parts = [dict(compact(part), lod="far") for part in parts]
            else:
                backing = dict(shell=binary(cut.astype("<f4").tobytes()))
            prior = pieces.get(owner, {}).get("parts", [])
            candidate = dict(id=owner, parts=prior+parts, **backing)
            size = len(encoded(candidate))
            total = used - sizes.get(owner, 0) + size
            if total > budget:
                row["hold"] = "budget"
                continue
            # Commit cuts and surfaces together. Rejected walls leave no holes.
            used, sizes[owner] = total, size
            pieces[owner], shells[owner] = candidate, cut
            row.pop("hold", None)
            row.update(selected=True, lod=lod)
            if fit:
                row["shellFit"] = fit
            if lod == "near" and len(pieces) == 12:
                break
    if not pieces:
        return None
    if admitted is not None:
        admitted.update(shells)
    layer = dict(header, buildings=list(pieces.values()))
    require(len(encoded(layer)) == used <= budget, "Invalid facade packet accounting")
    return layer


def estimated_layer(tile, targets, walls, meshes, admitted, hints, budget, measured_sha):
    """Extend the frozen cuts in an optional packet tied to the exact measured layer."""
    by_id = {w["wallId"]: w for w in walls}
    grouped = defaultdict(list)
    for row in targets:
        wall = by_id[row["wall"]]
        owner = row["building"]
        require(row["source"] == "procedural" and not row.get("selected")
                and wall["buildingId"] == owner and owner in meshes, "Invalid estimated wall")
        grouped[owner].append((row, wall))
    header = dict(kind="regional-street-estimates", schemaVersion=1, id=tile["id"], origin=tile["origin"],
                  buildingsSha256=tile["assets"]["buildings"]["sha256"], measuredSha256=measured_sha)
    pieces, counts = [], Counter()
    used = len(encoded(dict(header, buildings=[])))-1
    for owner, group in grouped.items():
        v, f = meshes[owner]
        shell = admitted[owner] if owner in admitted else v[f]
        # A mixed owner may already have a measured shop. Never infer a second one.
        display = None if owner in admitted else architecture.display_bay([w for _, w in group], hints.get(owner))
        plans, accepted = [], None
        for row, wall in group:
            cut = clip(shell, wall)
            fit = None
            if not len(cut) or np.array_equal(cut, shell):
                repair = recover_shell(shell, wall, allow_fold=True)
                if repair is None:
                    row["estimateHold"] = "shell"
                    counts["shell"] += 1
                    continue
                cut, fit = repair
            fold = fit and fit.get("fold")
            plan, features = architecture.recipe(wall, None, None if fold else fit, display)
            if fold:
                plan["fold"] = fold
            del plan["slot"]
            plan.update(wall=wall["wallId"], material=wall["material"], tint=architecture.linear(wall["tintSRGB"]))
            candidate = dict(id=owner, plans=plans+[plan], **shell_patch(meshes[owner], cut))
            size = len(encoded(candidate))
            if used+size > budget:
                row["estimateHold"] = "budget"
                counts["budget"] += 1
                continue
            shell = cut
            plans.append(plan)
            accepted = candidate, size
            row["estimate"] = dict(typology=wall["architecture"].get("typology", "neutral"),
                                   source="procedural", features=dict(features))
            if fit:
                row["estimate"]["shellFit"] = fit
                counts["recovered"] += 1
                if fold:
                    counts["folded"] += 1
            if features["shopfront"]:
                row["estimate"]["shopBasis"] = "parcel-permit"
            counts.update(features)
            counts["walls"] += 1
        if accepted:
            piece, size = accepted
            pieces.append(piece)
            used += size
            counts["buildings"] += 1
            if owner in admitted:
                counts["sharedBuildings"] += 1
    if not pieces:
        return None, counts
    packet = dict(header, buildings=pieces)
    require(len(encoded(packet)) == used <= budget, "Invalid estimate packet accounting")
    return packet, counts


def build(root, revision, out, corridor, budget=LIMIT, with_base=False, survey=None):
    manifest = verified(root/"integration.json", revision)
    require(manifest["kind"] == "regional-integration" and 0 < budget <= LIMIT, "Invalid street export")
    world, paths, pe = catalog(root, manifest)
    tiles = {t["id"]: t for t in world["tiles"]}
    evidence = completed_survey(survey, revision, tiles) if survey else None
    used = set(evidence.get("history", {}).get("used", [])) if evidence else set()
    history = {}
    checks = dict(evidence.get("history", {}).get("checks", {})) if evidence else {}
    follow_ups = {}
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
    summaries, descriptors, estimates = [], [], []
    estimated, typologies = Counter(), Counter()
    hints, detail = architecture.municipal_hints(), Counter()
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
        if evidence:
            stats = apply_sector(survey, evidence, key, rows, used)
            if stats:
                checks.update(stats["checks"])
                follow_ups[key] = stats
            observations = [r["survey"] for r in rows if "survey" in r]
            if observations:
                history[key] = observations
        selected = []
        admitted, measured_sha = {}, None
        base = asset(tile["assets"]["buildings"]) if rows else None
        if any(r["source"] == "mapillary" for r in rows):
            layer = measured_layer(tiles[key], rows, walls, asset(tile["facadeLods"]["near"]),
                                   base, budget, far=asset(tile["facadeLods"]["far"]), admitted=admitted)
            if layer:
                detail.update(architecture.attach(layer, rows, walls, hints, budget))
                data = encoded(layer)
                measured_sha = sha = digest(data)
                (dest/(sha+".json.gz")).write_bytes(gzip.compress(data, mtime=0))
                selected = [r for r in rows if r.get("selected")]
                descriptors.append(dict(id=key, sha256=sha, bytes=len(data), walls=len(selected),
                                        near=sum(r["lod"] == "near" for r in selected),
                                        buildings=len(layer["buildings"]), higher=sum(r["confidence"] == "higher"
                                                                                   for r in selected)))
        targets = [r for r in rows if r["source"] == "procedural"]
        if targets:
            packet, counts = estimated_layer(tiles[key], targets, walls, primitives(base), admitted, hints,
                                             budget, measured_sha)
            estimated.update(counts)
            typologies.update(row["estimate"]["typology"] for row in targets if "estimate" in row)
            if packet:
                data = encoded(packet)
                sha = digest(data)
                (dest/(sha+".json.gz")).write_bytes(gzip.compress(data, mtime=0))
                estimates.append(dict(id=key, sha256=sha, bytes=len(data), walls=counts["walls"],
                                      buildings=counts["buildings"], shared=counts["sharedBuildings"]))
        summaries.append(dict(id=key, total=len(walls), visible=len(rows), measured=sum(
            r["source"] == "mapillary" for r in rows), delivered=len(selected), targets=len(targets),
            near=sum(r["lod"] == "near" for r in selected),
            far=sum(r["lod"] == "far" for r in selected),
            budget=sum(r.get("hold") == "budget" for r in rows),
            surveyed=sum("survey" in r for r in selected),
            recovered=sum("shellFit" in r for r in selected),
            shell=sum(r.get("hold") == "shell" for r in rows),
            priority=sum(r["score"] for r in targets[:8])))
        atomic(out/"visibility"/(key+".json"), seal(dict(sector=key, revisionSource=revision, rows=rows)))
    totals = {field: sum(r[field] for r in summaries) for field in (
        "total", "visible", "measured", "delivered", "targets", "near", "far", "budget", "shell", "recovered", "surveyed")}
    ordered = [r["id"] for r in sorted(summaries, key=lambda row: (-row["priority"], row["id"])) if r["targets"]]
    batches = [ordered[i:i+8] for i in range(0, len(ordered), 8)]
    if len(batches) >= 2 and len(batches[-1]) == 1:
        batches[-1].insert(0, batches[-2].pop())
    provenance = dict(surveyHistory=dict(walls=history, used=sorted(used), revision=evidence["revision"])) if evidence else {}
    if evidence and "policy" in evidence["job"]:
        frontiers = {k: v["search"]["frontier"] for k, v in follow_ups.items() if v["search"]["unresolved"]}
        provenance["surveyHistory"].update(checks=checks, frontiers=frontiers)
        if "allocation" in evidence["job"]:
            require(recovery.summary(follow_ups, evidence["allocation"]) == evidence["totals"]["recovery"],
                    "Different recovery totals")
        review = adaptive.review(follow_ups, tiles)
        require(all(evidence["totals"][k] == v for k, v in review["totals"].items()),
                "Different adaptive survey totals")
        atomic(out/"complementary.json", seal(dict(job=evidence["job"], **review)))
        atomic(out/"complementary.geojson", adaptive.source_map(review["zones"], tiles))
    estimated.update(packets=len(estimates), peakBytes=max((r["bytes"] for r in estimates), default=0))
    require(estimated["walls"]+estimated["shell"]+estimated["budget"] == totals["targets"],
            "Incomplete estimate coverage")
    report = seal(dict(kind="street-visibility", estimates=dict(estimated, typologies=dict(typologies)),
                       architecture=dict(detail), integration=revision, samples=roads.n, sectors=summaries, **provenance,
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
        supplemental = estimates if target is world else [d for d in estimates if d["id"] in demo]
        if target is public:
            for entry in entries+supplemental:
                key = entry["id"]
                require(demo[key]["assets"]["buildings"] == tiles[key]["assets"]["buildings"]
                        and demo[key]["origin"] == tiles[key]["origin"], "Corridor building mismatch")
                folder.mkdir(exist_ok=True)
                name = entry["sha256"]+".json.gz"
                shutil.copyfile(dest/name, folder/name)
        index = dict(kind="regional-street-facades", schemaVersion=2, visualOnly=True, integration=revision,
                     catalog=target["revision"], attribution=ATTRIBUTION, tiles=entries, estimates=supplemental)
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
    parser.add_argument("--survey", type=Path, help="Apply a verified street survey to the original integration")
    parser.add_argument("--with-base", action="store_true", help="Stage the verified world for the corridor loader")
    args = parser.parse_args()
    build(args.root, args.revision, args.out, args.corridor, with_base=args.with_base, survey=args.survey)
