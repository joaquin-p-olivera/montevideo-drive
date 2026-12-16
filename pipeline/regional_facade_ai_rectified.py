"""Find additional sight lines and detect features on independent metric wall views."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from itertools import combinations
import logging
import os
from pathlib import Path

import numpy as np
from scipy.ndimage import map_coordinates

import regional_mapillary as m
from regional_facade_ai import independent, iou, plausible, summarize
from regional_facade_ai_model import Detector, MIN_SCORE
from regional_pbr_survey import SCALE, frames, projection
from regional_world import encoded, read, require

EXTRA = 48
GAP = 12


def supplement(lab, walls, obstacles, existing, token, stats):
    """Spend a bounded image budget on previously unused, visible camera positions."""
    tiles = [tile for tile in lab["tiles"] if tile["walls"]]
    images = {}
    with ThreadPoolExecutor(max_workers=3) as pool:
        for inventory, saturated in pool.map(lambda t: m.inventory(t["bounds"], token), tiles):
            stats["saturatedInventories"] += int(saturated)
            images.update({k: v for k, v in inventory.items() if k not in existing and v.get("captured_at")})
    endpoints = [w["endpoints"][::-1] if w["reverseAlong"] else w["endpoints"] for w in walls.values()]
    a, b = np.asarray(endpoints).transpose(1, 0, 2)
    direction = (b-a)/np.linalg.norm(b-a, axis=1)[:, None]
    normals = direction[:, [1, 0]] * [1, -1]
    segments = (list(walls), a, b, normals)
    selected = m.select(images, {t["id"] for t in tiles}, EXTRA, segments, obstacles)
    stats["supplementalRequested"] = len(selected)
    return [str(item["id"]) for item in selected]


def rectify_rgb(image, patch):
    """Use the calibrated inverse map. Row zero of the detector image is the top."""
    uv, valid = patch
    coords = uv[valid][:, ::-1].T - .5
    rgb = np.full((*valid.shape, 3), 127, np.uint8)
    for channel in range(3):
        rgb[:, :, channel][valid] = map_coordinates(image[:, :, channel], coords, order=1)
    return rgb[::-1], valid[::-1]


def choose_views(group):
    """Maximize shared visible area, then seek corroboration from a third view."""
    pairs = []
    for a, b in combinations(sorted(group, key=lambda v: v["id"]), 2):
        if independent(a, b):
            overlap = int(np.count_nonzero(a["mask"] & b["mask"]))
            if overlap >= SCALE**2:
                pairs.append((overlap, a, b))
    if not pairs:
        return []
    pairs.sort(key=lambda p: -p[0])
    _, first, second = pairs[0]
    chosen = {first["id"], second["id"]}
    for _, a, b in pairs[1:]:
        if (a["id"] in chosen) != (b["id"] in chosen):
            return [first, second, b if a["id"] in chosen else a]
    return [first, second]


def collect(stream, stats):
    views = defaultdict(list)
    for key, cam, image, sources, walls, obstacles in stream:
        usable = False
        for wid, stamp in sources.items():
            patch = projection(cam, walls[wid], obstacles)
            if patch is None:
                continue
            usable = True
            rgb, mask = rectify_rgb(image, patch)
            views[wid].append({"id": key, "date": stamp, "xy": cam.c[:2], "rgb": rgb,
                               "mask": mask, "hits": []})
        stats["usableImages"] += int(usable)
    return views


def pack(batch):
    """Pack up to four distinct wall crops with neutral gutters, without rescaling."""
    require(1 <= len(batch) <= 4, "Invalid batch size")
    require(len({wid for wid, _ in batch}) == len(batch), "Repeated wall in detector input")
    height = max(v["mask"].shape[0] for _, v in batch) + 2*GAP
    width = max(v["mask"].shape[1] for _, v in batch) + 2*GAP
    atlas = np.full((height*((len(batch)+1)//2), width*min(2, len(batch)), 3), 127, np.uint8)
    origins = []
    for n, (_, view) in enumerate(batch):
        h, w = view["mask"].shape
        x, y = width*(n % 2) + GAP, height*(n//2) + GAP
        atlas[y:y+h, x:x+w] = view["rgb"]
        origins.append((x, y))
    return atlas, origins


def unpack(view, origin, detections):
    """Reject seams, unobserved pixels and unrealistic boxes before any consensus."""
    ox, oy = origin
    mask = view["mask"]
    height, width = mask.shape
    hits = []
    for kind, score, (left, top, right, bottom) in sorted(detections, key=lambda d: -d[1]):
        x, y, r, b = left-ox, top-oy, right-ox, bottom-oy
        if score < MIN_SCORE[kind] or not (0 <= x < r <= width and 0 <= y < b <= height):
            continue
        rect = [round(float(k)/SCALE, 3) for k in (x, height-b, r-x, b-y)]
        if not plausible(kind, rect):
            continue
        coverage = float(mask[int(y):int(np.ceil(b)), int(x):int(np.ceil(r))].mean())
        if coverage < .85 or any(iou(rect, other["rectM"]) > .55 for other in hits):
            continue
        hits.append({"kind": kind, "score": round(float(score), 4), "rectM": rect,
                     "coverage": round(coverage, 4)})
    return hits


def measure(root, lab, observations, token, detector):
    stats, raw, projected = Counter(), Counter(), Counter()
    views = collect(frames(root, lab, observations, token, stats, expand=supplement), stats)
    selected = {wid: choose_views(group) for wid, group in sorted(views.items())}
    stats["wallsWithSharedArea"] = sum(bool(group) for group in selected.values())
    stats["byTile"] = {
        tile["id"]: {"eligible": len(tile["walls"]),
                     "sampled": sum(w["wallId"] in views for w in tile["walls"]),
                     "shared": sum(bool(selected.get(w["wallId"])) for w in tile["walls"])}
        for tile in lab["tiles"]
    }
    for rank in range(3):
        # Never let the detector see both views of a wall in one forward pass.
        pending = [(wid, group[rank]) for wid, group in selected.items() if len(group) > rank]
        for start in range(0, len(pending), 4):
            batch = pending[start:start+4]
            atlas, origins = pack(batch)
            detections = detector(atlas)
            stats["inferences"] += 1
            stats["crops"] += len(batch)
            raw.update(kind for kind, _, _ in detections)
            for (_, view), origin in zip(batch, origins):
                view["hits"] = unpack(view, origin, detections)
                projected.update(hit["kind"] for hit in view["hits"])
        logging.info("Completed view %d for %d walls", rank+1, len(pending))
    require(stats["inferences"] and raw, "No usable neural detections")
    return summarize(lab, observations, views, stats, raw, projected,
                     method="rectified-rgb-v1", pixelsPerM=SCALE, minimumSupport=.85)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("world", "lab", "observations", "model", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    token = os.environ.pop("MAPILLARY_ACCESS_TOKEN")
    require(token, "Mapillary token missing")
    result = measure(args.world, read(args.lab), read(args.observations), token, Detector(args.model))
    with args.out.open("xb") as output:
        output.write(encoded(result))
    logging.info("Rectified neural survey %s", result["stats"])
