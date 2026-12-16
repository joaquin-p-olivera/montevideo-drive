"""Measure visible exterior wall segments in a verified regional world using Mapillary."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from io import BytesIO
import json
import logging
import math
import os
from pathlib import Path
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

import numpy as np
from PIL import Image
from pyproj import Transformer
from scipy.spatial import cKDTree
from shapely import LineString, Point, STRtree, box, polygons

import facade_photos as photos
import facades
import regional_openings as openings
import regional_archive
import regional_facades
import regional_seams
from regional_world import GRID, digest, encoded, read, require
import world_grid

LOG = logging.getLogger("regional_mapillary")
PILOT = ("x-29_y-12", "x-24_y-12", "x0_y-9", "x1_y-9")
PROJECT = Transformer.from_crs("EPSG:4326", GRID["crs"], always_xy=True)
INVERSE = Transformer.from_crs(GRID["crs"], "EPSG:4326", always_xy=True)
GRAPH = "https://graph.mapillary.com/"
FIELDS = "id,computed_geometry,computed_compass_angle,captured_at,is_pano"
LUMA = np.array([.2126, .7152, .0722])


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def fetch(url, token=None):
    """Bound transfers. Never send authorization to a thumbnail or log a URL."""
    parsed = urlsplit(url)
    host = parsed.hostname or ""
    allowed = host == "graph.mapillary.com" if token else host.endswith((".fbcdn.net", ".mapillary.com"))
    require(allowed and parsed.scheme == "https" and parsed.port in (None, 443)
            and not parsed.username and not parsed.password, "Invalid Mapillary endpoint")
    headers = {"Authorization": "OAuth " + token} if token else {}
    for attempt in range(3):
        try:
            with build_opener(NoRedirect).open(Request(url, headers=headers), timeout=25) as res:
                data = res.read(12_000_001)
            require(len(data) <= 12_000_000, "Response too large")
            return json.loads(data) if token else data
        except HTTPError as exc:
            if exc.code not in (429, 500, 502, 503, 504) or attempt == 2:
                raise RuntimeError(f"Mapillary HTTP {exc.code}") from None
        except (URLError, TimeoutError, OSError):
            if attempt == 2:
                raise RuntimeError("Mapillary transport failed") from None
        time.sleep(2**attempt)


def inventory(bounds, token):
    # A full page can be silently capped without a paging cursor. Refine once
    # into four quadrants and report residual saturation instead of claiming completeness.
    def window(bbox):
        url = GRAPH+"images?"+urlencode({"fields": FIELDS, "limit": 200, "bbox": ",".join(map(str, bbox))})
        for _ in range(3):
            page = fetch(url, token)
            for item in page["data"]:
                if str(item["id"]).isascii() and str(item["id"]).isdigit():
                    images[str(item["id"])] = item
            url = page.get("paging", {}).get("next")
            if not url:
                return len(page["data"]) >= 200
        return True

    images = {}
    bbox = INVERSE.transform_bounds(*bounds)
    if not window(bbox):
        return images, False
    w, s, e, n = bbox
    x, y = (w+e)/2, (s+n)/2
    saturated = [window(q) for q in ((w,s,x,y), (x,s,e,y), (w,y,x,n), (x,y,e,n))]
    return images, any(saturated)


def location(item):
    coords = (item.get("computed_geometry") or {}).get("coordinates", [])
    if len(coords) != 2 or not all(isinstance(c, (float, int)) and math.isfinite(c) for c in coords):
        return None
    xy = PROJECT.transform(*coords)
    return xy if all(map(math.isfinite, xy)) else None


def visible_candidates(item, xy, segments, obstacles):
    """Cheap heading and plan-view visibility estimate before any JPEG transfer."""
    indices, a, b, normals = segments
    heading = math.radians(item["computed_compass_angle"])
    delta = (a+b)*.5 - xy
    distance = np.linalg.norm(delta, axis=1)
    direction = delta / np.maximum(distance[:, None], .001)
    forward = direction @ [math.sin(heading), math.cos(heading)]
    incidence = -np.sum(direction*normals, axis=1)
    if item.get("is_pano"):
        forward[:] = 1
    mask = (distance > 4) & (distance <= 45) & (forward > .86) & (incidence > .25)
    result = set()
    for k in np.flatnonzero(mask):
        end = (a[k]+b[k])*.5 + normals[k]*.1
        if not len(obstacles.query(LineString([xy, end]), predicate="intersects")):
            result.add(indices[k])
    return result


def select(images, tiles, limit, segments=None, obstacles=None, covered=None):
    """Prefer a second view per wall before spending the budget on dense sequences."""
    covered = covered or set()
    groups = defaultdict(list)
    visible = {}
    for key, item in images.items():
        xy = location(item)
        angle = item.get("computed_compass_angle")
        if xy is None or world_grid.tile_id(*world_grid.tile_at(*xy)) not in tiles:
            continue
        if (item.get("is_pano") and segments is None) or not isinstance(angle, (float, int)) or not math.isfinite(angle):
            continue
        if segments is not None:
            visible[key] = visible_candidates(item, xy, segments, obstacles)
            if not visible[key]:
                continue
        cell = (math.floor(xy[0]/48), math.floor(xy[1]/48), int(angle % 360 // 90))
        groups[cell].append((-(item.get("captured_at") or 0), key, xy))
    options = []
    for cell, group in groups.items():
        chosen = []
        for date, key, xy in sorted(group, key=lambda r: (-len(visible.get(r[1], ())), r[:2])):
            if all(math.dist(xy, p) >= 2 for p in chosen):
                options.append((len(chosen)//2, digest(encoded(cell)), len(chosen)%2, key))
                chosen.append(xy)
    # Greedy multi-cover with a stable spatial tie break. A wall gains most
    # from a second viewpoint. Beyond four views favor other wall segments.
    options.sort()
    selected, counts = [], Counter()
    while options and len(selected) < limit:
        def score(option):
            key = option[3]
            date = images[key].get("captured_at") or 0
            # Mild recency preference, preserving strong views of missing walls.
            weight = 1 + .3*np.clip((date-1451606400000)/315576000000, 0, 1)
            gain = sum((3, 5, 2, 1, 0)[min(counts[k], 4)] * (.35 if k in covered else 1.)
                       for k in visible.get(key, ()))
            return gain*weight, date
        best = max(options, key=score)
        options.remove(best)
        key = best[3]
        selected.append(images[key])
        counts.update(visible.get(key, ()))
    return selected


class Panorama(photos.Camera):
    """Full equirectangular projection in OpenSfM right/down/forward axes."""
    def project(self, pts):
        x, y, z = ((pts-self.c) @ self.R.T).T
        u = (np.arctan2(x, z)/(2*np.pi)+.5)*self.w
        v = (np.arctan2(y, np.hypot(x, z))/np.pi+.5)*self.h
        valid = (u >= 2) & (u < self.w-2) & (v >= 2) & (v < self.h-2)
        return np.column_stack((u, v)), valid


def download(item, token):
    """Decode in memory. Keep failures categorical to avoid leaking signed URLs."""
    try:
        pano = bool(item.get("is_pano"))
        thumbnail = "thumb_2048_url" if pano else "thumb_1024_url"
        fields = "id,camera_type,camera_parameters,computed_rotation,"+thumbnail
        meta = fetch(GRAPH+str(item["id"])+"?"+urlencode({"fields": fields}), token)
        if str(meta["id"]) != str(item["id"]):
            return "identity"
        if meta.get("camera_type") not in (("spherical", "equirectangular") if pano else ("perspective",)):
            return "unsupported-camera"
        params = meta.get("camera_parameters") or []
        rotation = meta.get("computed_rotation") or []
        if not pano and (not params or not .1 < params[0] < 4):
            return "calibration"
        if len(rotation) not in (0, 3) or not np.isfinite(params+rotation).all():
            return "calibration"
        raw = fetch(meta.pop(thumbnail))
        with Image.open(BytesIO(raw)) as image:
            if image.format != "JPEG" or image.width*image.height > 5_000_000 or min(image.size) < 128:
                return "image-size"
            if pano and abs(image.width/image.height-2) > .02:
                return "unsupported-crop"
            return {**item, **meta}, np.asarray(image.convert("RGB"))
    except RuntimeError as exc:
        return str(exc)
    except (ValueError, KeyError, TypeError, OSError, Image.DecompressionBombError):
        return "invalid-image-or-metadata"


class Terrain:
    """Nearest supported 2 m terrain vertex, in the same native Z frame as the buildings."""
    def __init__(self, root, tiles):
        vertices = []
        for tile in tiles:
            blob = (root / tile["assets"]["terrain"]["path"]).read_bytes()
            for v, _ in regional_seams.primitives(blob).values():
                x, y = tile["bounds"][:2]
                vertices.append(np.column_stack((x+v[:, 0].astype(float), y-v[:, 2].astype(float), v[:, 1])))
        points = np.vstack(vertices)
        self.tree = cKDTree(points[:, :2])
        self.z = points[:, 2]

    def at(self, x, y):
        distance, i = self.tree.query((x, y))
        return float(self.z[i]) if distance <= 2 else math.nan


def context(root, tiles, buildings, target):
    """Include neighbors for occlusion. Emit measurements only for the selected owner."""
    region = box(*target["bounds"]).buffer(2*photos.MAX_DIST)
    ids = sorted(k for k, (_, poly) in buildings.items() if poly.intersects(region))
    polygons = [buildings[k][1] for k in ids]
    owners = {buildings[k][0]["owner"] for k in ids}
    ground = {}
    for sid in owners:
        blob = (root / tiles[sid]["assets"]["buildings"]["path"]).read_bytes()
        for bid, (v, _) in regional_seams.primitives(blob).items():
            ground[bid] = float(v[:, 1].min())
    heights = [buildings[k][0]["heightM"] for k in ids]
    bases = [ground[k] for k in ids]
    segments = photos.walls(polygons)
    require(segments, "No exterior walls in selected context")
    arrays = tuple(np.asarray(a) for a in zip(*segments))
    return ids, segments, (arrays, polygons, heights, bases, STRtree(polygons))


def road_index(root, tiles, target):
    """Use actual draped road triangles across boundaries, excluding sidewalks."""
    extent = box(*target["bounds"]).buffer(100)
    triangles = []
    for tile in tiles.values():
        if not extent.intersects(box(*tile["bounds"])):
            continue
        data = (root / tile["assets"]["streets"]["path"]).read_bytes()
        road = regional_seams.primitives(data).get("road")
        if road is None:
            continue
        vertices, faces = road
        x, y = tile["bounds"][:2]
        xy = np.column_stack((x+vertices[:, 0].astype(float), y-vertices[:, 2].astype(float)))
        triangles.extend(polygons(xy[faces]))
    return STRtree(triangles)


def frontage(segment, roads, obstacles):
    """Require at least two clear outward rays to the road within 25 m."""
    _, a, b, normal = segment
    clear = 0
    for t in (.25, .5, .75):
        p = a + (b-a)*t
        start = Point(p + normal*.05)
        ray = LineString([start, p + normal*25])
        hits = roads.query(ray, predicate="intersects")
        if not len(hits):
            continue
        distance = min(start.distance(ray.intersection(roads.geometries[i])) for i in hits)
        # A collapsed road triangle can match the spatial query but intersect
        # in an empty line. NaN cannot locate a point or prove visibility.
        if not math.isfinite(distance):
            continue
        path = LineString([start, ray.interpolate(distance)])
        if distance > 0 and not len(obstacles.query(path, predicate="intersects")):
            clear += 1
    return "likely-street" if clear >= 2 else "unconfirmed"


def measure(cam, image, scene):
    """Normalize white balance and lighting against the other visible wall segments."""
    if isinstance(cam, Panorama):
        # sample_photo has a forward-cone prefilter. Sweep four headings
        # without changing the projection and deduplicate overlapping cones.
        found = {}
        for axis in ((1, 0), (0, 1), (-1, 0), (0, -1)):
            cam.fwd = np.array(axis)
            for row in photos.sample_photo(cam, image, *scene):
                found[row[1]] = row
        seen = list(found.values())
    else:
        seen = photos.sample_photo(cam, image, *scene)
    if len(seen) < 3:
        return []
    pixels = image[::8, ::8].reshape(-1, 3)
    clean = pixels[photos.clean(pixels)].astype(float)
    if len(clean) < 200:
        return []
    mean = clean.mean(axis=0)
    wb = np.clip(mean.mean()/np.maximum(mean, 1), .8, 1.2)
    rgb = np.array([row[2] for row in seen])*wb
    lum = np.maximum(rgb @ LUMA, 1)
    reference = np.median(lum)
    return [(row[1], rgb[j]/lum[j], lum[j]/reference, row[3], row[5])
            for j, row in enumerate(seen) if row[4] <= 45]


def summarize(views):
    """One vote per image. Require two camera positions and consistent chromaticity."""
    unique = {v["id"]: v for v in views}
    rows = [unique[key] for key in sorted(unique)]
    if len(rows) < 2 or not any(math.dist(a["xy"], b["xy"]) >= 2 for a in rows for b in rows):
        return None
    colors = np.array([v["chroma"] for v in rows])
    center = np.median(colors, axis=0)
    spread = float(np.median(np.abs(colors-center).max(axis=1)))
    if spread > .06:
        return None
    rel = float(np.median([v["rel"] for v in rows]))
    rgb = np.clip(center*np.clip(.78*rel, .22, .93), 0, 1)
    result = {"rgb": np.round(rgb, 4).tolist(), "photos": len(rows),
              "samples": sum(v["samples"] for v in rows), "spread": round(spread, 5),
              "brick": round(float(np.median([v["brick"] for v in rows])), 4),
              "brick_views": sum(v["brick"] >= .33 for v in rows)}
    accepted = facades.trusted_colors([{**result, "footprint": 0}])
    if not accepted:
        return None
    material, tint = facades.from_photo(accepted[0], None, None)
    calibrated = sum(v["rotation"] for v in rows)
    sources = []
    for row in rows:
        stamp = row.get("captured_at")
        date = (datetime.fromtimestamp(stamp/1000, timezone.utc).date().isoformat()
                if type(stamp) in (float, int) and 0 < stamp < 4_102_444_800_000 else None)
        sources.append({"imageId": row["id"], "capturedDateUTC": date})
    return {**result, "estimatedMaterial": material, "tintSRGB": tint,
            "confidence": "higher" if calibrated >= 3 and spread <= .03 else "limited",
            "rotatedViews": calibrated, "sources": sources}


def quality(wall):
    return (wall["confidence"] == "higher", max(s["capturedDateUTC"] or "" for s in wall["sources"]),
            wall["photos"], -wall["spread"])


def previous(data, revision, buildings):
    require(data.get("kind") == "regional-wall-observations" and data.get("worldRevision") == revision
            and data.get("crs") == GRID["crs"] and data.get("schemaVersion") == 1
            and data.get("revision") == digest(encoded({k:v for k,v in data.items() if k != "revision"})),
            "Incompatible previous measurements")
    seen, result = set(), defaultdict(list)
    for w in data["walls"]:
        bid, key = w["buildingId"], w["wallId"]
        require(bid in buildings and key not in seen and key == digest(encoded([bid,w["endpoints"]]))[:24],
                "Invalid previous wall")
        seen.add(key)
        result[buildings[bid][0]["owner"]].append(w)
    return result


def wall_key(bid, segment):
    ends = sorted(np.round(segment[1:3], 3).tolist())
    return digest(encoded([bid, ends]))[:24]


def export_rows(ids, segments, observations, buildings, roads, obstacles, prior=()):
    by_id = {w["wallId"]: w for w in prior}
    best = {}
    for k, views in sorted(observations.items()):
        stats = summarize(views)
        if not stats:
            continue
        index, a, b, _ = segments[k]
        bid = ids[index]
        ends = sorted(np.round([a, b], 3).tolist())
        wall_id = digest(encoded([bid, ends]))[:24]
        facing = frontage(segments[k], roads, obstacles)
        old = by_id.get(wall_id)
        new = {"buildingId": bid, "wallId": wall_id, "endpoints": ends, "frontage": facing,
               "openings": openings.consensus(views), **stats}
        if old and quality(old) > quality(new):
            new = {**old, "openings": old.get("openings") or new["openings"]}
        elif old and not new["openings"]:
            new["openings"] = old.get("openings", [])
        by_id[wall_id] = new
    walls = list(by_id.values())
    for wall_id, wall in sorted(by_id.items()):
        bid, facing = wall["buildingId"], wall["frontage"]
        stats = {k:v for k,v in wall.items() if k not in ("buildingId", "frontage", "endpoints", "openings", "wallId")}
        rank = (facing == "likely-street", stats["photos"], -stats["spread"], stats["samples"], wall_id)
        if bid not in best or rank > best[bid][0]:
            best[bid] = (rank, stats)
    rows = []
    for bid, (_, stats) in sorted(best.items()):
        record, poly = buildings[bid]
        rows.append({**stats, "buildingId": bid, "footprint": bid, "padron": record["parcel"],
                     "x": round(poly.centroid.x, 3), "y": round(poly.centroid.y, 3)})
    return sorted(walls, key=lambda r: r["wallId"]), rows


def stream_images(selected, token):
    # Keep at most six decoded frames in memory even if the first request stalls.
    with ThreadPoolExecutor(max_workers=3) as pool:
        for i in range(0, len(selected), 6):
            yield from pool.map(lambda item: download(item, token), selected[i:i+6])


def process(root, tiles, buildings, sid, limit, token, prior=()):
    target = tiles[sid]
    ids, segments, scene = context(root, tiles, buildings, target)
    w, s, e, n = target["bounds"]
    bounds = (w-45, s-45, e+45, n+45)
    nearby = {key:t for key,t in tiles.items() if box(*bounds).intersects(box(*t["bounds"]))}
    terrain = Terrain(root, nearby.values())
    images, truncated = inventory(bounds, token)
    owned = set(target["buildingIds"])
    idx, a, b, normals = scene[0]
    eligible = np.asarray([ids[i] in owned for i in idx])
    segments_for_selection = (np.flatnonzero(eligible), a[eligible], b[eligible], normals[eligible])
    known = {w["wallId"] for w in prior}
    covered = {k for k in np.flatnonzero(eligible) if wall_key(ids[idx[k]], segments[k]) in known}
    require(len(covered) == len(known), "Previous segments do not match current geometry")
    selected = select(images, nearby, limit, segments_for_selection, scene[-1], covered)
    neighbors = panoramas = 0
    skipped = Counter()
    observations = defaultdict(list)
    analyzed = 0
    for result in stream_images(selected, token):
        if isinstance(result, str):
            skipped[result] += 1
            continue
        meta, image = result
        camera = Panorama if meta.get("is_pano") else photos.Camera
        cam = camera(meta, (0, 0), terrain, PROJECT, image.shape[1], image.shape[0])
        if not np.isfinite(cam.c).all():
            skipped["unknown-ground"] += 1
            continue
        analyzed += 1
        neighbors += int(world_grid.tile_id(*world_grid.tile_at(*cam.c[:2])) != sid)
        panoramas += int(isinstance(cam, Panorama))
        for k, chroma, rel, samples, brick in measure(cam, image, scene):
            if buildings[ids[segments[k][0]]][0]["owner"] == sid:
                i = idx[k]
                candidates = openings.detect(cam, image, segments[k], scene[3][i], scene[2][i])
                observations[k].append({"id": str(meta["id"]), "xy": cam.c[:2], "chroma": chroma,
                                        "rel": rel, "samples": samples, "brick": brick, "candidates": candidates,
                                        "captured_at": meta.get("captured_at"),
                                        "rotation": bool(meta.get("computed_rotation"))})
    roads = road_index(root, tiles, target)
    walls, rows = export_rows(ids, segments, observations, buildings, roads, scene[-1], prior)
    report = {"tile": sid, "buildings": len(target["buildingIds"]), "inventory": len(images),
              "neighbors": neighbors, "panoramas": panoramas, "baselineSegments": len(known),
              "newSegments": len(walls)-len(known),
              "singleViewProposals": dict(Counter(kind for views in observations.values()
                                                  for v in views for kind, _ in v["candidates"])),
              "openings": dict(Counter(o["kind"] for w in walls for o in w.get("openings", []))),
              "truncated": truncated, "selected": len(selected), "analyzed": analyzed,
              "skipped": dict(skipped), "observedSegments": len(observations),
              "acceptedSegments": len(walls), "matchedBuildings": len(rows),
              "likelyStreet": sum(w["frontage"] == "likely-street" for w in walls)}
    LOG.info("Coverage %s", json.dumps(report, sort_keys=True))
    require(not selected or analyzed or set(skipped) <= {"unsupported-camera", "calibration", "unknown-ground"},
            "All downloads failed")
    return report, walls, rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--world", type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--tile", action="append")
    parser.add_argument("--limit", type=int, default=48)
    parser.add_argument("--prior", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    token = os.environ.get("MAPILLARY_ACCESS_TOKEN")
    require(token, "Missing MAPILLARY_ACCESS_TOKEN")
    regional_archive.verify_world(args.world, args.revision)
    world = read(args.world/"world.json")
    tiles = {t["id"]: t for t in world["tiles"]}
    selected = args.tile or PILOT
    require(1 <= args.limit <= 100 and 1 <= len(selected) <= 12 and len(set(selected)) == len(selected)
            and set(selected) <= tiles.keys(), "Invalid selection")
    buildings = regional_facades.owned(world, args.world)
    result = {"kind": "regional-wall-observations", "schemaVersion": 1, "worldRevision": args.revision,
              "crs": GRID["crs"], "source": "Mapillary", "tiles": [], "walls": [], "buildings": []}
    prior = read(args.prior) if args.prior else None
    cached = previous(prior, args.revision, buildings) if prior is not None else {}
    result["priorRevision"] = prior["revision"] if prior is not None else None
    for sid in selected:
        report, walls, rows = process(args.world, tiles, buildings, sid, args.limit, token, cached.get(sid, []))
        result["tiles"].append(report)
        result["walls"].extend(walls)
        result["buildings"].extend(rows)
    result["revision"] = digest(encoded(result))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("xb") as out:
        out.write(encoded(result))


if __name__ == "__main__":
    main()
