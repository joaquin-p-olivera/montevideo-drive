"""Extract the Rivera pilot layers and identify local building 879 in a restored world."""
import base64
import gzip
import json
from pathlib import Path
import subprocess

import numpy as np
import shapely

import config
from regional_campaign import atomic, seal
from regional_facades import owned
from regional_seams import audit_geometry, primitives
from regional_world import digest, read, require

ROOT = Path(__file__).resolve().parents[1]
LOCAL_ID = 879
# Half a 16-bit XY step across 1099 x 999 m plus half a 1 cm XY grid
# step is under 2 cm in Euclidean distance. Report even the thin overlaps.
BOUNDARY_BAND_M = .02


def roof_triangles(assets):
    """Project the actual indexed roof triangles, preserving recesses and courtyards."""
    arrays = read(assets/"city.json")["arrays"]
    raw = base64.b64decode((assets/"city.b64.txt").read_bytes())

    def load(name, kind, dtype):
        a = arrays[name]
        require(a["type"] == kind, f"Unexpected encoding for {name}")
        return np.frombuffer(raw, dtype, count=a["count"], offset=a["offset"])

    spec = arrays["roof_pos"]
    vertices = load("roof_pos", "u16q", "<u2").reshape(-1, 3)
    owners = load("roof_bld", "uint16", "<u2")
    indices = load("roof_idx", "uint32", "<u4").reshape(-1, 3)
    require(len(vertices) == len(owners) and np.all(indices < len(owners)), "Invalid roof mesh")
    ids = owners[indices]
    require(np.all(ids == ids[:, :1]), "Check local roof IDs")
    points = vertices[indices] * np.array(spec["span"]) / 65535 + spec["min"]
    origin = np.mean(np.array(config.BBOX).reshape(2, 2), axis=0)
    return ids[:, 0], points[:, :, :2] + origin


def project(points):
    polygons = shapely.polygons(points)
    return shapely.union_all(polygons[shapely.area(polygons) > 0])


def roof(assets):
    ids, points = roof_triangles(assets)
    outline = project(points[ids == LOCAL_ID])
    require(outline.is_valid and outline.area > 0, "Invalid local roof projection")
    return outline


def compare(outline, models, pivot=None, *, local_id=LOCAL_ID):
    """A strong overlap nominates a counterpart for PE review, never a deletion."""
    if pivot is not None:
        require(outline.distance(shapely.Point(pivot)) < 5, "Recheck the local storefront anchor")
    interior = outline.buffer(-BOUNDARY_BAND_M)
    candidates = []
    for bid, (building, footprint) in models.items():
        if not outline.intersects(footprint):
            continue
        shared = outline.intersection(footprint).area
        if shared > 0:
            iou = shared / (outline.area + footprint.area - shared)
            candidates.append(dict(id=bid, owner=building["owner"], footprintM2=round(footprint.area, 3),
                                   overlapM2=round(shared, 3), iou=round(iou, 6),
                                   interiorOverlap=interior.intersection(footprint).area > 0))
    candidates.sort(key=lambda b: (-b["iou"], b["id"]))
    supported = [c for c in candidates if c["interiorOverlap"]]
    unique = len(supported) == 1 and supported[0]["iou"] >= .8
    return dict(localId=local_id, projectedRoofM2=round(outline.area, 3), candidates=candidates,
                boundaryBandM=BOUNDARY_BAND_M, visualOwner="local",
                proposedId=supported[0]["id"] if unique else None,
                automaticSuppression=False)


def selection(world, audit):
    """Include every core layer plus crossing buildings owned outside the square."""
    external = audit["externalWorld"]
    areas = audit["pilotSquareMeters"]
    require(external["revision"] == world["revision"] and external["tiles"] == len(world["tiles"])
            and not external["missing"] and external["pilotPercent"] == 100
            and not any(external["routeGaps"].values()), "Incomplete Rivera or control route coverage")
    tiles = {t["id"]: t for t in world["tiles"]}
    require(areas.keys() == {"x0_y-8", "x0_y-7", "x1_y-8", "x1_y-7"}
            and round(sum(areas.values()), 2) == 90000 and areas.keys() <= tiles.keys(),
            "Unexpected Rivera crop")
    paths, rows = set(), []
    for sid, area in sorted(areas.items()):
        tile = tiles[sid]
        paths.update(a["path"] for a in tile["assets"].values())
        for dep in tile["buildingDependencies"]:
            owner = tiles[dep["tile"]]
            require(set(dep["ids"]) <= set(owner["buildingIds"]), "Missing building owner")
            paths.add(owner["assets"]["buildings"]["path"])
        rows.append(dict(id=sid, intersectionM2=area, coverage=tile["coverage"],
                         unresolved=tile["missingBuildingReferences"],
                         dependencies=[d["tile"] for d in tile["buildingDependencies"]]))
    return rows, sorted(paths)


def check_external(city, world, rows, center):
    """Reject missing neighbors with an actual footprint inside the pilot."""
    x, y = center
    square = shapely.box(x-150, y-150, x+150, y+150)
    by_tile = {sid: r for r in world["regions"] for sid in r["tileIds"]}
    for row in rows:
        if not row["unresolved"]:
            continue
        source = by_tile[row["id"]]["footprints"]["path"]
        features = {f["id"]: f for f in read(city/source)["features"]}
        for ref in row["unresolved"]:
            feature = features[ref["id"]]
            footprint = shapely.geometry.shape(feature["geometry"])
            require(feature["properties"]["owner"] == ref["owner"]
                    and footprint.intersection(square).area == 0,
                    f"Unresolved building in Rivera crop: {ref['id']}")


def seams(city, tiles):
    # Check each internal boundary even when both cells came from the same batch.
    edges, corners = audit_geometry(city, tiles, {t["id"]: t["id"] for t in tiles})
    require(len(edges) == 12 and len(corners) == 2 and all(r["passed"] for r in edges + corners),
            "Rivera surface discontinuity")
    return dict(edges=edges, corners=corners)


def export(city, world, index, certificate, out):
    # The independent GE audit runs validateCatalog, including unique ownership and frames.
    audit = json.loads(subprocess.check_output(
        ["node", ROOT/"web/tools/s18-coverage.mjs", city/"world.json"]))
    rows, paths = selection(world, audit)
    check_external(city, world, rows, audit["center"])
    fronts = {t["id"]: t for t in index["tiles"]}
    for row in rows:
        entry = fronts[row["id"]]
        row["appearance"] = {k: entry[k] for k in ("fronts", "measuredTints", "missingPhotos")}
    outline = roof(config.WEB_ASSETS_DIR)
    match = compare(outline, owned(world, city), audit["pivot"])
    core = [t for t in world["tiles"] if t["id"] in audit["pilotSquareMeters"]]
    if match["proposedId"]:
        owner = next(t for t in core if match["proposedId"] in t["buildingIds"])
        mesh = primitives((city/owner["assets"]["buildings"]["path"]).read_bytes())
        vertices, _ = mesh[match["proposedId"]]
        match["regionalMinZ"] = round(float(vertices[:, 1].min()) + owner["origin"][2], 3)
        match["localBaseZ"] = read(config.WEB_ASSETS_DIR/"city.json")["buildings"][LOCAL_ID][0]
    report = seal(dict(kind="regional-rivera-inspection", schemaVersion=1, certificate=certificate,
                       worldRevision=world["revision"], indexRevision=index["revision"],
                       localMesh=digest((config.WEB_ASSETS_DIR/"city.b64.txt").read_bytes()),
                       audit=audit, sectors=rows, storefront=match, assets=paths,
                       unresolvedInsideCrop=0, seams=seams(city, core)))
    # restore() has already verified all content addresses against this certificate.
    (out/"assets").mkdir(parents=True)
    for path in [*paths, "world.json"]:
        (out/(path+".gz")).write_bytes(gzip.compress((city/path).read_bytes(), compresslevel=6, mtime=0))
    atomic(out/"rivera.json", report)
