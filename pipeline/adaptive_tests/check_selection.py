"""Compare camera allocations on road geometry with synthetic poses and neutral pixels."""
from collections import Counter
from pathlib import Path
import sys

import numpy as np
from shapely import get_coordinates

import regional_adaptive_diagnostics as diagnostics
import regional_adaptive_photometry as light
import regional_adaptive_review as review
import regional_adaptive_selection as selection
import regional_adaptive_views as views
import regional_facades
import regional_mapillary as survey
import regional_revisit_views as revisit
from regional_world import read, require


def inventory(roads):
    """Point both ways along the longest edge of sampled pavement triangles."""
    images = {}
    for road in roads[::max(1, len(roads)//160)]:
        points = get_coordinates(road)[:3]
        edges = points-np.roll(points, 1, axis=0)
        direction = edges[np.linalg.norm(edges, axis=1).argmax()]
        heading = np.degrees(np.arctan2(*direction))
        xy = survey.INVERSE.transform(*points.mean(axis=0))
        for turn in (0, 180):
            key = str(len(images)+1)
            images[key] = dict(id=key, computed_geometry=dict(coordinates=xy), captured_at=1790000000000,
                               computed_compass_angle=float((heading+turn) % 360))
    return images


def compare(root, tiles, owners, sid, targets, prior):
    _, _, scene, focus, _, nearby, terrain, blockers = views.sampling_context(root, tiles, owners, sid, targets)
    _, a, b, normals = scene[0]
    ix = np.array(sorted(focus))
    checks = {k: prior[wid] for k, wid in focus.items() if wid in prior}
    roads = survey.road_index(root, {sid: tiles[sid]}, tiles[sid])
    images = inventory(roads.geometries)

    def pick(screen=None):
        return revisit.select(images, set(), nearby, (ix, a[ix], b[ix], normals[ix]), scene[-1], 24, checks,
                              trace=diagnostics.Trace(), prefer_support=True, preflight=screen)

    original, before = pick()
    screen = selection.Screen(images, terrain, scene, blockers)
    selected, after = pick(screen)
    require(len(selected) == len(original) and after >= before
            and screen.changed == set(selected)-set(original), "Allocation regression")
    totals = Counter(sectors=1, selected=len(original), beforePairs=before, afterPairs=after,
                     tested=screen.tested, weak=screen.weak, replaced=len(screen.changed))
    # Vary the optics from the preview. This tests geometric support only,
    # never the color or the exposure of an actual street photograph.
    pixels = np.full((576, 1024, 3), 105, np.uint8)
    for kind, keys in (("before", set(original)-set(selected)), ("after", screen.changed)):
        for key in sorted(keys):
            meta = dict(images[key], camera_parameters=[.72])
            cam = views.camera_for(meta, pixels, terrain)
            if np.isfinite(cam.c).all():
                rows = light.measure(cam, pixels, scene, blockers, Counter())
                hits = {k for k, *_ in rows if k in focus}
                totals[kind+"Hits"] += len(hits)
                totals[kind+"Useful"] += int(bool(hits))
    return totals


def check(seed, roots):
    prior = {w["wallId"]: w for w in review.sealed(seed/"observations.json")["walls"]}
    seen, totals = set(), Counter()
    for root in roots:
        world = read(root/"world.json")
        tiles = {t["id"]: t for t in world["tiles"]}
        require(seen.isdisjoint(tiles), "Duplicate benchmark sector")
        seen.update(tiles)
        if "regions" not in world:
            world["regions"] = [dict(footprints=world["footprints"], tileIds=list(tiles))]
        owners = regional_facades.owned(world, root)
        for sid in sorted(tiles):
            data = read(seed/"index"/(sid+".json"))
            targets = {w["wallId"] for b in data["buildings"] for w in b["fronts"]
                       if "appearance" not in w or w["appearance"]["confidence"] == "limited"}
            if targets:
                totals.update(compare(root, tiles, owners, sid, targets, prior))
    require(totals["selected"], "No benchmark views")
    return dict(totals)


if __name__ == "__main__":
    print("Simulated selection, changed views only", check(Path(sys.argv[1]), map(Path, sys.argv[2:])))
