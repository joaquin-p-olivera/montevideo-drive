"""Evaluate road inspection candidates against real Mapillary frames without storing images."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import json
import logging
import math
import os
from pathlib import Path
from urllib.parse import urlencode

import numpy as np
from scipy.spatial import cKDTree

from regional_road_photo_match import MODEL, decide, grid_camera, match, samples
from regional_road_survey import checked
from regional_world import digest, encoded, index_of, require
from world_grid import GRID, tile_bounds


def targets(refined, corridors):
    """Resolve the active geometry only. A longer zebra supersedes its earlier cores."""
    base = checked(refined/"index.json", "regional-road-refinement")
    extra = checked(corridors/"index.json", "regional-road-corridors")
    for key in ("reviewRevision", "sampleRevision", "crs"):
        require(base[key] == extra[key], "Mixed review layers")
    require(base["crs"] == GRID["crs"] and base["inspectionOnly"] and extra["inspectionOnly"],
            "Expected inspection data")
    rows, sectors = {}, []
    for a, b in zip(base["tiles"], extra["tiles"], strict=True):
        sid = a["id"]
        index_of(sid)
        require(sid == b["id"] and sid not in sectors, "Different sector lists")
        sectors.append(sid)
        for root, entry in ((refined, a), (corridors, b)):
            raw = (root/(sid+".json")).read_bytes()
            require(digest(raw) == entry["sha256"], "Damaged inspection sector")
            tile = json.loads(raw)
            require(tile["id"] == sid and tile["inspectionOnly"], "Wrong inspection sector")
            for line in tile.get("paint", [])+tile.get("zebras", [])+tile.get("additions", []):
                if line["status"] != "candidate":
                    continue
                if "probeIndex" in line:
                    line.update(kind="zebra", id=f'{sid}/zebra/{line["probeIndex"]}')
                if "replaces" in line:
                    old = rows.pop(line["replaces"])
                    require(old["sector"] == sid and old["kind"] == line["kind"] == "zebra",
                            "Unexpected replacement")
                require(line["id"] not in rows, "Duplicate photo target")
                rows[line["id"]] = dict(line, sector=sid)
    return rows, dict(refinement=base["revision"], corridors=extra["revision"],
                      sectors=sectors, attribution=base["attribution"])


def candidates(item, tree):
    """Look ahead of the camera, retaining all directions for panoramas."""
    xy = np.array(item["xy"])
    indices = tree.query_ball_point(xy, 24)
    if not indices:
        return []
    delta = tree.data[indices]-xy
    distance = np.linalg.norm(delta, axis=1)
    angle = math.radians(item["computed_compass_angle"])
    forward = delta @ [math.sin(angle), math.cos(angle)]
    ok = (distance >= 7) & ((forward > .85*distance) | bool(item["is_pano"]))
    return [(i, float(d)) for i, d, keep in zip(indices, distance, ok) if keep]


def plan(rows, images, limit, prior=None):
    keys = sorted(rows)
    if not keys:
        return []
    tree = cKDTree([np.mean(np.vstack(rows[k]["pathsXY"]), axis=0) for k in keys])
    choices, covers = defaultdict(list), {}
    seen = {v["photo"] for views in (prior or {}).values() for v in views}
    for key, item in sorted(images.items()):
        if key in seen:
            continue
        nearby = candidates(item, tree)
        if prior is not None:
            nearby = [(i, d) for i, d in nearby if any(
                v["status"] == "response" and v["sequence"] != item["sequence"]
                and math.dist(v["xy"], item["xy"]) >= 4 for v in prior[keys[i]])]
        covers[key] = [keys[i] for i, _ in nearby]
        for i, d in nearby:
            choices[keys[i]].append((abs(d-12), -item["captured_at"], key))

    selected, used = [], defaultdict(list)
    for options in choices.values():
        options.sort()
    # Give the scarce crossing and stop sites first access to the budget.
    order = sorted(choices, key=lambda k: (rows[k]["kind"] == "solid", rows[k]["kind"] == "dashed",
                                           len(choices[k]), digest(encoded(k))))
    for round_id in range(8 if prior is not None else 3):
        for target in order:
            if len(selected) >= limit:
                return selected
            prior = used[target]
            if len(prior) > round_id:
                continue
            for _, _, key in choices[target]:
                frame = images[key]
                if any(math.dist(frame["xy"], prev["xy"]) < 4 or
                       (round_id == 1 and frame["sequence"] == prev["sequence"]) for prev in prior):
                    continue
                selected.append((frame, covers[key]))
                for k in covers[key]:
                    used[k].append(frame)
                break
    return selected


def inventory(sid, token):
    """One bounded page per selected sector plus a camera halo."""
    import regional_mapillary as api
    w, s, e, n = tile_bounds(*index_of(sid))
    bbox = api.INVERSE.transform_bounds(w-25, s-25, e+25, n+25)
    query = urlencode(dict(fields=api.FIELDS+",sequence", bbox=",".join(map(str, bbox)), limit=500))
    page = api.fetch(api.GRAPH+"images?"+query, token)
    images = {}
    for item in page["data"]:
        key = str(item["id"])
        xy = api.location(item)
        angle = item.get("computed_compass_angle")
        sequence = item.get("sequence")
        if (not xy or not key.isascii() or not key.isdecimal() or not isinstance(sequence, str)
                or not sequence or not isinstance(angle, (float, int)) or not math.isfinite(angle)
                or not isinstance(item.get("captured_at"), int)):
            continue
        images[key] = dict(item, id=key, xy=xy)
    return images, bool(page.get("paging", {}).get("next") or len(page["data"]) >= 500)


class RoadPlane:
    """Road height relative to the camera. No DEM is needed for this local estimate."""
    def at(self, x, y):
        return 0.


def observe(frame, keys, rows, traces, token, model):
    import regional_mapillary as api
    download = api.download(frame, token)
    if isinstance(download, str):
        return download if download in ("unsupported-camera", "calibration", "image-size") else "unavailable"
    meta, rgb = download
    if not meta.get("computed_rotation"):
        return "uncalibrated"
    camera = api.Panorama if meta["is_pano"] else api.photos.Camera
    cam = camera(meta, (0, 0), RoadPlane(), api.PROJECT, rgb.shape[1], rgb.shape[0])
    cam.panoramic = bool(meta["is_pano"])
    if model == MODEL:
        cam = grid_camera(cam, api.PROJECT, *meta["computed_geometry"]["coordinates"][:2])
    info = dict(photo=frame["id"], sequence=frame["sequence"], xy=[round(c, 3) for c in frame["xy"]],
                capturedAt=frame["captured_at"], panoramic=cam.panoramic)
    return {key: dict(info, **match(rows[key], cam, rgb, traces[key], fine=model == MODEL)) for key in keys}


def collect(rows, token, limit, prior=None, model=MODEL, observer=observe):
    require(model in (None, MODEL), "Unsupported measurement model")
    require(token and 0 < limit <= 4000, "Missing Mapillary access or invalid frame limit")
    images, views = {}, defaultdict(list)
    metrics = Counter()
    sectors = sorted({r["sector"] for r in rows.values()})

    def search(sid):
        try:
            return inventory(sid, token)
        except (RuntimeError, ValueError, TypeError, KeyError, OSError):
            return None

    with ThreadPoolExecutor(max_workers=4) as pool:
        for result in pool.map(search, sectors):
            if result is None:
                metrics["inventoryFailed"] += 1
                continue
            batch, capped = result
            images.update(batch)
            metrics["searched"] += 1
            metrics["capped"] += int(capped)
        require(images or not rows, "No usable camera inventory")
        selected = plan(rows, images, limit, prior)
        metrics.update(available=len(images), selected=len(selected), budget=limit)
        logging.info("Camera search %s", dict(metrics))
        traces = {k: samples(rows[k]) for k in {key for _, keys in selected for key in keys}}

        def task(job):
            return observer(*job, rows, traces, token, model)

        for i, result in enumerate(pool.map(task, selected), 1):
            if isinstance(result, str):
                metrics["skip/"+result] += 1
            else:
                metrics["analyzed"] += 1
                for k, observation in result.items():
                    views[k].append(observation)
            if i % 100 == 0:
                logging.info("Processed %d of %d camera requests", i, len(selected))
    require(metrics["analyzed"] or not rows or (prior is not None and not selected), "No usable calibrated photographs")
    return dict(metrics, model=model), views


def publish(rows, source, metrics, views, out):
    decisions = []
    counts = Counter()
    for key, row in sorted(rows.items()):
        observations = views.get(key, [])
        decision = decide(observations)
        counts[decision["decision"]] += 1
        decisions.append(dict(id=key, sector=row["sector"], kind=row["kind"], views=observations, **decision))
    report = dict(kind="road-photo-validation", schemaVersion=1, inspectionOnly=True, crs=GRID["crs"],
                  source=source, metrics=metrics, totals=dict(counts), targets=decisions)
    report["revision"] = digest(encoded(report))
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("xb") as stream:
        stream.write(encoded(report))
    logging.info("Results %s, %s", metrics, dict(counts))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("refined", "corridors", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    parser.add_argument("--limit", type=int, required=True)
    args = parser.parse_args()
    rows, source = targets(args.refined, args.corridors)
    stats, views = collect(rows, os.environ.get("MAPILLARY_ACCESS_TOKEN"), args.limit)
    publish(rows, source, stats, views, args.out)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
