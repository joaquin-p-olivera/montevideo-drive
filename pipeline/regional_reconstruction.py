"""Replay a sealed multi-camera survey and test reversible regional mesh edits."""
import argparse
from base64 import b64decode
from io import BytesIO
import logging
import os
from pathlib import Path
import re
import tempfile

import numpy as np
from PIL import Image

from regional_campaign import atomic, seal
import regional_mapillary as survey
import regional_pilot as pilot
import regional_pilot_vision as vision
from regional_reconstruction_fit import fit
from regional_reconstruction_gate import verdict
from regional_reconstruction_mesh import facades, street
from regional_reconstruction_shell import cut_shell
import regional_reconstruction_surface as surface
from regional_world import digest, encoded, read, require


def validated(report, revision, tile, limit):
    require(report["kind"] == "regional-pilot" and report["inspectionOnly"] and "overlay" not in report
            and seal({k: v for k, v in report.items() if k != "revision"}) == report
            and report["integration"] == revision and report["sector"] == tile["id"]
            and report["origin"] == tile["origin"] and report["modelRevision"] == vision.REVISION
            and report["location"]["crs"] == "EPSG:5382", "Mismatched survey")
    frames = {r["imageId"]: r for r in report["frames"]}
    require(0 < len(frames) == len(report["frames"]) <= limit <= 16 and
            all(re.fullmatch("[0-9]+", k) and r["rectifiedHash"] for k, r in frames.items()), "Invalid view budget")
    used = set()
    for item in report["location"]["landmarks"]:
        ids = item["support"]
        require(len(ids) >= 2 and len({s.split("/")[0] for s in ids}) == len(ids)
                and used.isdisjoint(ids) and item["id"] == digest(encoded([item["kind"], ids]))[:24],
                "Repeated or invalid triangulation")
        for key in ids:
            image, index = key.split("/")
            require(index.isdigit() and frames[image]["candidates"][int(index)]["kind"] == item["kind"],
                    "Wrong landmark evidence")
        used.update(ids)
    return frames


def references(frames, tile, terrain, token, model, segment=None):
    """Only admit the identical calibrated RGB input used for triangulation."""
    result = {}
    segment = segment or vision.segmenter(model)
    items = [dict(id=k, is_pano="panoramaRotation" in frames[k]) for k in frames]
    for sample in survey.stream_images(items, token):
        require(not isinstance(sample, str), "Incomplete camera replay")
        meta, pixels = sample
        key = str(meta["id"])
        pose = frames[key].get("sourcePose", frames[key]["pose"])
        position = np.add(tile["origin"], pose["position"])
        meta["computed_geometry"] = dict(coordinates=survey.INVERSE.transform(*position[:2]))
        camera_type = survey.Panorama if "panoramaRotation" in frames[key] else survey.photos.Camera
        cam = camera_type(meta, (0, 0), terrain, survey.PROJECT, pixels.shape[1], pixels.shape[0])
        cam.c, cam.R = position, np.array(frames[key].get("panoramaRotation", pose["rotation"]))
        rgb, mask, fov = vision.rectify(cam, pixels, np.array(pose["rotation"]))
        require(abs(pose["fov"]-fov) < 1e-8 and digest(rgb.tobytes()) == frames[key]["rectifiedHash"],
                "Camera replay changed")
        labels = segment(rgb)
        result[key] = rgb, mask & ~np.isin(labels, vision.EXCLUDE), labels == 17
    require(result.keys() == frames.keys(), "Missing reference")
    return result


def capture(page, frames, enabled):
    rendered = {}
    for key, frame in frames.items():
        data = page.evaluate("""async pose => {
            if (!await window.capturePose(pose)) throw Error('Empty scene');
            return document.querySelector('canvas').toDataURL().split(',')[1];
        }""", dict(frame["pose"], enabled=sorted(enabled)))
        with Image.open(BytesIO(b64decode(data))) as image:
            rgb = np.asarray(image.convert("RGB"))
        require(rgb.shape == (vision.HEIGHT, vision.WIDTH, 3) and rgb.std(axis=(0, 1)).max() > 2,
                "Invalid review render")
        rendered[key] = rgb
    return rendered


def stage(work, tile, files, layers, walls, frames, photos, landmarks, diagnostics=None):
    edits, enabled, replacements, held = [], set(), {}, []

    def layer(name, glb, variant=None):
        path = work/(name+".glb")
        path.write_bytes(glb)
        files[path.name] = path
        layers.append(dict(path=path.name, owner=tile["id"], offset=[0, 0, 0], variant=variant))

    road, walk = surface.surfaces(files[tile["assets"]["streets"]["path"]])
    for item in landmarks:
        # Prefer long tracks. Pairs must also pass stricter image-space limits.
        if (not item.get("refinement", {}).get("stable", True)
                or item["owner"] != tile["id"] or item["rmsPx"] > 4 or
                (len(item["support"]) == 2 and (item["angleDeg"] < 7 or item["rmsPx"] > 2))):
            held.append(item["id"])
            continue
        if len(edits) >= 8:
            held.append(item["id"])
            continue
        placement = surface.check(item, tile["origin"], road, walk)
        if item.get("requiresAlignment") and not item["alignment"]["applied"]:
            placement["compatible"] = False
        item = dict(item, surface=placement)
        key = item["id"]
        layer(key, street(item, tile["origin"], frames), key)
        edits.append(item)
    proposals = fit(walls, frames, photos)
    if proposals:
        original = tile["facadeLods"]["near"]
        regenerated = digest(facades(walls, expected=original["sha256"])[0])
        if regenerated != original["sha256"]:
            # The original file has already passed prepare(). Never replace it
            # when this version of the exporter cannot reproduce it exactly.
            require(diagnostics is not None, "Cannot reproduce facade baseline")
            diagnostics.update(reason="facade-baseline-mismatch", expected=original["sha256"],
                               actual=regenerated, walls=[edit["id"] for edit, _ in proposals])
            logging.warning("Holding facade proposals for %s: %s", tile["id"], diagnostics)
            return edits, enabled, replacements, held
        layers[:] = [r for r in layers if r["path"] != original["path"]]
        replacements = {e["id"]: wall for e, wall in proposals}
        unchanged = [w for w in walls if w["wallId"] not in replacements]
        if unchanged:
            layer("remaining", facades(unchanged)[0])
        by_id = {w["wallId"]: w for w in walls}
        for edit, wall in proposals:
            key = edit["id"]
            enabled.add("base-"+key)
            layer("base-"+key, facades([by_id[key]])[0], "base-"+key)
            layer(key, facades([wall])[0], key)
            edits.append(edit)
    return edits, enabled, replacements, held


def evaluate(page, work, out, frames, photos, edits, enabled):
    before = capture(page, frames, enabled)
    for key, rgb in before.items():
        Image.fromarray(rgb).save(out/(key+"-before.png"))
    decisions = []
    for edit in edits:
        key = edit["id"]
        proposed = (enabled-{"base-"+key}) | {key}
        after = capture(page, frames, proposed)
        decision = verdict(edit, frames, photos, before, after)
        approved = decision["decision"] == "accepted"
        if approved:
            before, enabled = after, proposed
        category = "accepted" if approved else "rejected"
        model = (work/(key+".glb")).read_bytes()
        path = out/category/(key+".glb")
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(model)
        decision["model"] = dict(path=path.relative_to(out).as_posix(), sha256=digest(model))
        decisions.append(decision)
        logging.info("%s %s %s", edit["kind"], key, decision["decision"])
    for key, rgb in before.items():
        Image.fromarray(rgb).save(out/(key+"-after.png"))
    return decisions


def run(args, *, photos=None):
    from playwright.sync_api import sync_playwright
    report = read(args.evidence)
    tile, _, _, files, layers = pilot.prepare(args.root, args.revision, args.sector)
    frames = validated(report, args.revision, tile, args.frames)
    details = tile["details"]
    require(details == "facades/"+tile["id"]+".json" and digest((args.root/details).read_bytes())
            == read(args.root/"integration.json")["files"][details], "Invalid facade metadata")
    walls = read(args.root/details)["walls"]
    if photos is None:
        token = os.environ.pop("MAPILLARY_ACCESS_TOKEN", None)
        require(token, "Camera access required")
        terrain = survey.Terrain(args.root, [tile])
        photos = references(frames, tile, terrain, token, args.model)
    else:
        require(photos.keys() == frames.keys() and all(
            digest(photos[key][0].tobytes()) == frame["rectifiedHash"] for key, frame in frames.items()),
            "Changed in-memory evidence")
    args.out.mkdir(parents=True)
    shell = None
    if walls:
        source = tile["assets"]["buildings"]["path"]
        shell = cut_shell(files[source].read_bytes(), walls, args.out/"shell.glb")
        files[shell["path"]] = args.out/shell["path"]
        for layer in layers:
            if layer["owner"] == tile["id"] and layer["path"] == source:
                layer["path"] = shell["path"]
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        work = Path(tmp)
        diagnostics = {}
        edits, enabled, replacements, held = stage(work, tile, files, layers, walls, frames, photos,
                                                   report["location"]["landmarks"], diagnostics)
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),
                                     args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
        page = browser.new_page(viewport={"width": 800, "height": 500})
        pilot.browser_scene(page, files, layers, work)
        decisions = evaluate(page, work, args.out, frames, photos, edits, enabled)
        browser.close()
    accepted = [r["id"] for r in decisions if r["decision"] == "accepted"]
    result = dict(kind="regional-reconstruction", schemaVersion=1, inspectionOnly=True, sector=args.sector,
                  origin=tile["origin"], integration=args.revision, survey=report["revision"],
                  attribution=report["attribution"], frames=list(frames), held=held,
                  decisions=decisions, accepted=accepted, shell=shell)
    if diagnostics:
        result["heldFacades"] = diagnostics
    if set(accepted) & replacements.keys():
        updated = [replacements[w["wallId"]] if w["wallId"] in accepted and w["wallId"] in replacements
                   else w for w in walls]
        glb, stats, ranges = facades(updated)
        (args.out/"near.glb").write_bytes(glb)
        result["near"] = dict(path="near.glb", sha256=digest(glb), ranges=ranges, **stats)
    atomic(args.out/"report.json", seal(result))


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("root", "model", "evidence", "out"):
        parser.add_argument("--"+flag, type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--sector", required=True)
    parser.add_argument("--frames", required=True, type=int)
    run(parser.parse_args())
