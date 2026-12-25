"""Run a single-sector Babylon inspection with in-memory street photography."""
import argparse
from collections import Counter
from io import BytesIO
import logging
import math
import os
from pathlib import Path
from types import SimpleNamespace
import subprocess
import tempfile
from urllib.parse import urlsplit

import numpy as np
from PIL import Image

import regional_mapillary as survey
from regional_campaign import atomic, seal
import regional_pilot_vision as vision
import regional_pilot_views as views
import regional_pilot_registration as registration
import regional_reconstruction_surface as surface
from regional_pilot_location import locate
from regional_pilot_refine import improve
from regional_road_photo_match import grid_camera
from regional_world import digest, index_of, read, require

WEB = Path(__file__).resolve().parents[1]/"web"


def context_tiles(sectors, sid):
    ix, iy = index_of(sid)
    return {key for key in sectors if max(abs(a-b) for a, b in zip(index_of(key), (ix, iy))) <= 1}


def prepare(root, expected, sid):
    """Check the exact PE and GE slice before exposing a file to the browser."""
    index_of(sid)
    manifest = read(root/"integration.json")
    require(manifest["kind"] == "regional-integration" and manifest["revision"] == expected
            and manifest == seal({k: v for k, v in manifest.items() if k != "revision"}), "Unexpected integration")

    def checked(name):
        path = root/name
        require(path.resolve().is_relative_to(root.resolve()) and not Path(name).is_absolute()
                and digest(path.read_bytes()) == manifest["files"][name], "Damaged pilot input")
        return path

    pe, ge = [read(checked(name+".json")) for name in ("pe", "ge")]
    for layer in (pe, ge):
        require(layer["inspectionOnly"] and layer["worldRevision"] == manifest["worldRevision"]
                and layer["indexRevision"] == manifest["indexRevision"]
                and [t["id"] for t in layer["tiles"]] == manifest["sectors"], "Mixed integrations")
    sectors = {t["id"]: t for t in pe["tiles"]}
    tile = sectors[sid]
    sim = next(t for t in ge["tiles"] if t["id"] == sid)
    require(pe["axes"] == ["east", "up", "south"] and sim["origin"] == tile["origin"]
            and all(sim[k] == tile["assets"][k] for k in ("terrain", "streets")), "GE geometry mismatch")
    shapes = read(checked(sim["data"]))
    require(shapes["id"] == sid and shapes["origin"] == tile["origin"], "Wrong simulation data")
    network = read(checked(ge["network"]))
    crossings = [c for c in network["crossings"] if sid in (c["a"][0], c["b"][0])]
    files, layers = {}, []
    # Include the eight adjacent ground tiles even where no building crosses the seam.
    # Global ownership keeps each mesh unique. Use distant facade detail outside the target.
    nearby = context_tiles(sectors, sid)
    owners = nearby | {d["tile"] for d in tile["dependencies"]}
    for owner in [sid]+sorted(owners-{sid}):
        other = sectors[owner]
        offset = np.subtract(other["origin"], tile["origin"]).tolist()
        assets = other["assets"]
        geometry = list(assets.values()) if owner in nearby else [assets["buildings"]]
        if other["facadeLods"]:
            geometry.append(other["facadeLods"]["near" if owner == sid else "far"])
        for asset in geometry:
            name = asset["path"]
            require(name.endswith(".glb") and manifest["files"][name] == asset["sha256"], "Wrong model")
            files[name] = checked(name)
            layers.append(dict(path=name, offset=offset, owner=owner))
    return tile, shapes, crossings, files, layers


def browser_scene(page, files, layers, folder):
    js = folder/"pilot.js"
    subprocess.run(["node_modules/.bin/esbuild", "src/regional-pilot.mjs", "--bundle", "--format=esm",
                    "--outfile="+str(js)], cwd=WEB, check=True)
    html = f'<canvas width="{vision.WIDTH}" height="{vision.HEIGHT}"></canvas><script type="module" src="pilot.js"></script>'

    def serve(route):
        url = urlsplit(route.request.url)
        name = url.path[1:]
        if url.netloc != "pilot.invalid":
            route.abort()
        elif not name:
            route.fulfill(body=html, content_type="text/html")
        elif name == "pilot.js":
            route.fulfill(path=js, content_type="text/javascript")
        elif name in files:
            route.fulfill(path=files[name], content_type="model/gltf-binary")
        else:
            route.abort()

    page.route("**/*", serve)
    page.on("pageerror", lambda error: logging.error("Babylon error %s", error))
    page.goto("https://pilot.invalid/")
    page.wait_for_function("typeof window.loadPilot === 'function'")
    result = page.evaluate("layers => window.loadPilot(layers)", layers)
    require(result["vertices"] > 0, "Empty scene")
    return result


class BlankCapture(ValueError):
    """The inspection camera has no usable rendered detail."""


def capture(page, pose, path):
    active = page.evaluate("pose => window.capturePose(pose)", pose)
    if not active:
        raise BlankCapture("Empty frame")
    frame = page.locator("canvas").screenshot()
    with Image.open(BytesIO(frame)) as png:
        rgb = np.asarray(png.convert("RGB"))
    require(rgb.shape == (vision.HEIGHT, vision.WIDTH, 3), "Resized Babylon capture")
    if rgb.std(axis=(0, 1)).max() <= 2:
        raise BlankCapture("Blank Babylon capture")
    path.write_bytes(frame)
    return rgb


class NoCoverage(ValueError):
    """All selected views lacked usable evidence."""


def recover_border(args, tile, anchors, token):
    manifest = read(args.root/"integration.json")
    pe = args.root/"pe.json"
    require(digest(pe.read_bytes()) == manifest["files"]["pe.json"], "Different camera context")
    sectors = {t["id"]: t for t in read(pe)["tiles"]}
    nearby = [sectors[k] for k in sorted(context_tiles(sectors, tile["id"]))]
    for other in nearby:
        asset = other["assets"]["terrain"]
        path = args.root/asset["path"]
        require(path.resolve().is_relative_to(args.root.resolve()) and
                digest(path.read_bytes()) == asset["sha256"] == manifest["files"][asset["path"]],
                "Different camera terrain")
    cameras = survey.Terrain(args.root, nearby)
    selected, truncated = views.border_views(tile["bounds"], anchors, args.frames, token, cameras)
    if len(selected) < min(args.frames, 2):
        extra, capped = views.alternate_views(tile["bounds"], anchors, args.frames, token, cameras)
        for item in extra:
            if len(selected) < args.frames and all(
                    math.dist(survey.location(item), survey.location(prev)) >= 3 for prev in selected):
                selected.append(item)
        truncated |= capped
    return selected, truncated, cameras


def guarded_poses(records, trials, tile, terrain, road, walk):
    """Admit a visual improvement only if stable owner tracks survive re-triangulation."""
    origin = tile["origin"]

    def solve():
        result = improve(locate(records, origin, terrain), records, origin, terrain)
        surface.align(result, records, origin, terrain, road, walk)
        accepted = {t["id"] for t in result["landmarks"]
                    if t["owner"] == tile["id"] and t["refinement"]["stable"]}
        supported = {t["id"] for t in result["landmarks"] if t["id"] in accepted
                     and surface.check(t, origin, road, walk)["compatible"]}
        return result, accepted, supported

    location, stable, supported = solve()
    for frame in records:
        if frame["imageId"] not in trials:
            continue
        pose, score, path, original = trials[frame["imageId"]]
        frame["pose"] = pose
        updated, new_stable, new_supported = solve()
        calibration = frame["calibration"]
        if stable <= new_stable and supported <= new_supported:
            location, stable, supported = updated, new_stable, new_supported
            frame["comparison"] = score
            calibration["applied"] = True
            path.replace(original)
        else:
            frame["pose"] = frame["sourcePose"]
            calibration["heldForTracks"] = sorted((stable-new_stable) | (supported-new_supported))
            path.unlink()
    return location


def inspect_views(page, args, tile, terrain, crossings, token, segment=None, photos=None):
    require(token and args.model, "Live inspection requires camera access and local model weights")
    images, truncated = survey.inventory(tile["bounds"], token)
    anchors, review, attribution = views.anchors(tile, crossings)
    details = tile["details"]
    require(details == "facades/"+tile["id"]+".json" and digest((args.root/details).read_bytes())
            == read(args.root/"integration.json")["files"][details], "Invalid facade metadata")
    walls = read(args.root/details)["walls"]
    selected, coverage = views.frontage(images, tile["bounds"], anchors, walls, args.frames)
    if getattr(args, "previous", None):
        selected, stats = views.revisit(images, selected, tile["bounds"], tile["origin"], args.frames,
                                         *args.previous, token)
        coverage.update(stats)
    camera_ground = terrain
    if not selected:
        selected, capped, camera_ground = recover_border(args, tile, anchors, token)
        truncated |= capped
        coverage["fallbackViews"] = len(selected)
        coverage["panoramaCrops"] = sum(bool(item.get("is_pano")) for item in selected)
    road, walk = surface.surfaces(args.root/tile["assets"]["streets"]["path"])
    curbs = registration.curb_samples(road, walk, terrain, tile["origin"])
    segment = segment or vision.segmenter(args.model)
    skipped, records, trials = Counter(), [], {}
    for sample in survey.stream_images(selected, token):
        if isinstance(sample, str):
            skipped[sample] += 1
            continue
        meta, rgb = sample
        if not meta.get("computed_rotation"):
            skipped["missing-rotation"] += 1
            continue
        camera_type = survey.Panorama if meta.get("is_pano") else survey.photos.Camera
        cam = camera_type(meta, (0, 0), camera_ground, survey.PROJECT, rgb.shape[1], rgb.shape[0])
        cam = grid_camera(cam, survey.PROJECT, *meta["computed_geometry"]["coordinates"])
        if not np.isfinite(cam.c).all():
            skipped["unknown-ground"] += 1
            continue
        projection = {}
        rotation = cam.R
        if meta.get("is_pano"):
            projection["panoramaRotation"] = cam.R.tolist()
            heading = math.radians(meta["computed_compass_angle"])
            c, s = math.cos(heading), math.sin(heading)
            rotation = np.array([[c, -s, 0.], [0., 0., -1.], [s, c, 0.]])
        corrected, valid, fov = vision.rectify(cam, rgb, rotation)
        if valid.mean() < .6:
            skipped["unsupported-crop"] += 1
            continue
        identifier = str(meta["id"])
        pose = dict(position=(cam.c-tile["origin"]).tolist(), rotation=rotation.tolist(), fov=fov)
        try:
            rendered = capture(page, pose, args.out/(identifier+".png"))
        except BlankCapture:
            logging.warning("Holding unusable Babylon view %s", identifier)
            skipped["blank-render"] += 1
            continue
        labels = segment(corrected)
        if photos is not None:
            photos[identifier] = corrected, valid & ~np.isin(labels, vision.EXCLUDE), labels == 17
        candidates = vision.components(labels, valid)
        score = vision.compare(corrected, rendered, labels, valid)
        source_pose = pose
        trial = registration.propose(pose, curbs, labels, valid)
        calibration = dict(applied=False)
        if trial:
            candidate, stats = trial
            calibration.update(stats, originalScore=score)
            path = args.out/(identifier+"-trial.png")
            try:
                revised = capture(page, candidate, path)
                checked = vision.compare(corrected, revised, labels, valid)
                if registration.accept(score, checked):
                    trials[identifier] = candidate, checked, path, args.out/(identifier+".png")
            except BlankCapture:
                calibration["blank"] = True
            finally:
                if identifier not in trials:
                    path.unlink(missing_ok=True)
        records.append(dict(**projection, sourcePose=source_pose, calibration=calibration, imageId=identifier, rectifiedHash=digest(corrected.tobytes()), capturedAt=meta.get("captured_at"), pose=pose,
                            candidates=candidates, comparison=score))
        logging.info("Compared %s with %d candidates, %s", identifier, len(candidates), score)
    if not records:
        raise NoCoverage(f"No calibrated views among {len(selected)} frames. Skipped {skipped}")
    location = guarded_poses(records, trials, tile, terrain, road, walk)
    for record in records:
        pose = record["pose"]
        camera = SimpleNamespace(c=np.add(tile["origin"], pose["position"]), R=np.array(pose["rotation"]))
        associate(record["candidates"], crossings, camera, terrain, pose["fov"])
    scores = [r["comparison"] for r in records if r["comparison"]["status"] == "compared"]
    median = {k: float(np.median([r[k] for r in scores])) for k in ("rgbMAE", "edgeF1")} if scores else None
    return dict(frontage=coverage, location=location, compared=len(scores), median=median, selectionAnchors=len(anchors),
                roadReview=review, attribution=attribution, model=vision.MODEL, modelRevision=vision.REVISION, inventoryTruncated=truncated,
                selected=len(selected), skipped=skipped, frames=records,
                detections=Counter(c["kind"] for r in records for c in r["candidates"]))


def associate(candidates, crossings, camera, terrain, fov):
    """Link nearby projected GE points for review only. Do not snap geometry."""
    focal = vision.HEIGHT/(2*math.tan(fov/2))
    for crossing in crossings:
        start, end = crossing["pathXY"][0], crossing["pathXY"][-1]
        for index, xy in enumerate((start, end, np.mean([start, end], axis=0))):
            point = np.array([*xy, terrain.at(*xy)])
            x, y, z = camera.R @ (point-camera.c)
            if not 2 < z < 40:
                continue
            u, v = vision.WIDTH/2+focal*x/z, vision.HEIGHT/2+focal*y/z
            kind = "crossing" if index == 2 else "curb-ramp"
            for item in candidates:
                a, b, c, d = item["boxXYXY"]
                if item["kind"] == kind and a-6 <= u <= c+6 and b-6 <= v <= d+6:
                    item.setdefault("projectedLinks", []).append(dict(crossing=crossing["id"], point=index))


def run(args, *, token=None, segment=None, photos=None):
    from playwright.sync_api import sync_playwright
    require(0 <= args.frames <= 16, "Out of range camera budget")
    token = token or os.environ.pop("MAPILLARY_ACCESS_TOKEN", None)
    tile, shapes, crossings, files, layers = prepare(args.root, args.revision, args.sector)
    overlay = getattr(args, "overlay", None)
    overlay_revision = getattr(args, "overlay_revision", None)
    require(bool(overlay) == bool(overlay_revision), "Supply both overlay and revision")
    if overlay:
        from regional_reconstruction_package import apply_map
        files, layers = apply_map(overlay, overlay_revision, args.revision, tile, files, layers)
    terrain = survey.Terrain(args.root, [tile])
    args.out.mkdir(parents=True)
    with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),
                                     args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
        page = browser.new_page(viewport={"width": 800, "height": 500})
        scene = browser_scene(page, files, layers, Path(tmp))
        scene["sectors"] = sorted({layer["owner"] for layer in layers})
        report = dict(kind="regional-pilot", schemaVersion=1, inspectionOnly=True, integration=args.revision,
                      sector=args.sector, origin=tile["origin"], scene=scene, crossings=len(crossings),
                      obstacles=len(shapes["obstacles"]), cameraHeightM=survey.photos.CAM_H)
        if overlay:
            report["overlay"] = overlay_revision
        if args.frames:
            report.update(inspect_views(page, args, tile, terrain, crossings, token, segment, photos))
        else:
            x, y = np.mean(np.array(tile["bounds"]).reshape(2, 2), axis=0)
            pose = dict(position=[128, 128, terrain.at(x, y)+10],
                        rotation=[[1, 0, 0], [0, 0, -1], [0, 1, 0]], fov=1.)
            capture(page, pose, args.out/"control.png")
            report.update(control=pose, frames=[])
        browser.close()
    atomic(args.out/"report.json", seal(report))
    logging.info("Rendered %s with %s", args.sector, scene)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--sector", required=True)
    parser.add_argument("--frames", type=int, default=0)
    parser.add_argument("--model", type=Path)
    parser.add_argument("--overlay", type=Path)
    parser.add_argument("--overlay-revision")
    parser.add_argument("--out", type=Path, required=True)
    run(parser.parse_args())
