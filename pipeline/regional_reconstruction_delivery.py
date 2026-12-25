"""Compile a deployable near-detail overlay from a sealed inspection campaign."""
import argparse
import logging
import os
from collections import Counter
from pathlib import Path
import shutil
import tempfile

import numpy as np
from PIL import Image

from regional_campaign import atomic, seal
import regional_pilot as pilot
from regional_reconstruction import capture, validated
from regional_reconstruction_campaign import plan
from regional_reconstruction_mesh import facades, street
from regional_reconstruction_package import mount, verified
from regional_world import digest, read, require


def explain_difference(generated, expected):
    """Locate differing binary buffers without logging mesh or image content."""
    import struct
    from regional_world import glb_json

    a, b = glb_json(generated), glb_json(expected)
    logging.error("Rebuild lengths %d/%d. Differing sections %s", len(generated), len(expected),
                  sorted(k for k in a.keys() | b.keys() if a.get(k) != b.get(k)))
    if a["bufferViews"] != b["bufferViews"]:
        return
    base = [28+struct.unpack_from("<I", blob, 12)[0] for blob in (generated, expected)]
    for i, entry in enumerate(a["bufferViews"]):
        start = entry.get("byteOffset", 0)
        size = entry["byteLength"]
        u, v = [blob[offset+start:offset+start+size] for blob, offset in zip((generated, expected), base)]
        if u == v:
            continue
        changed = np.flatnonzero(np.frombuffer(u, np.uint8) != np.frombuffer(v, np.uint8))
        logging.error("Buffer %d differs in %d bytes. First differing byte %d", i, len(changed), changed[0])


def rebuild(walls, patch, source=None):
    """Check the final combined GLB against only the accepted changes."""
    by_id = {w["wallId"]: w for w in walls}
    require(len(by_id) == len(walls), "Repeated facade")
    for edit in patch["walls"]:
        wall = by_id.pop(edit["id"])
        require(wall["appearanceSource"] == "procedural", "Measured facade")
        wall.update(tintSRGB=edit["tintSRGB"], material=edit["material"])
        for change in edit["changes"]:
            opening = wall["openings"][change["index"]]
            require(opening["kind"] == "window" and opening["status"] == "procedural"
                    and "nearRectM" not in opening, "Protected opening")
            opening["nearRectM"] = change["nearRectM"]
    glb, _, ranges = facades(walls, expected=patch["assets"]["near.glb"])
    if source and digest(glb) != patch["assets"]["near.glb"]:
        explain_difference(glb, source.read_bytes())
    require(digest(glb) == patch["assets"]["near.glb"] and ranges == patch["ranges"],
            "Near model differs from accepted changes")
    return glb


def check_edits(root, tile, report, patch, frames, source=None):
    edits = {d["id"]: d for d in report["decisions"] if d["decision"] == "accepted"}
    keys = [w["id"] for w in patch["walls"]] + patch["additions"]
    require(len(keys) == len(edits) and set(keys) == set(edits) == set(report["accepted"]),
            "Package changed accepted set")
    if patch["walls"]:
        for wall in patch["walls"]:
            edit = edits[wall["id"]]
            require(edit["kind"] == "facade" and all(edit[k] == v for k, v in wall.items()),
                    "Wrong facade edit")
        name = tile["details"]
        require(name == "facades/"+tile["id"]+".json" and digest((root/name).read_bytes())
                == read(root/"integration.json")["files"][name], "Wrong facade input")
        rebuild(read(root/name)["walls"], patch, source)
    for key in patch["additions"]:
        edit = edits[key]
        require(edit["owner"] == tile["id"] and edit["refinement"]["stable"]
                and edit["surface"]["compatible"] and digest(street(edit, tile["origin"], frames))
                == patch["assets"][key+".glb"], "Wrong street edit")


def compare(images, folder):
    # A combined mesh may change depth ties along edges. Block material discrepancies.
    results = []
    for key, image in images.items():
        with Image.open(folder/(key+"-after.png")) as reference:
            expected = np.asarray(reference.convert("RGB"))
        require(image.shape == expected.shape, "Resized review")
        delta = np.abs(image.astype(float)-expected)
        results.append(dict(imageId=key, mae=float(delta.mean()),
                            changedFraction=float((delta.max(axis=2) > 2).mean())))
    return results


def replay(browser, scene, frames, folder):
    page = browser.new_page(viewport={"width": 800, "height": 500})
    try:
        with tempfile.TemporaryDirectory() as tmp:
            pilot.browser_scene(page, *scene, Path(tmp))
            return compare(capture(page, frames, []), folder)
    finally:
        page.close()


def deliver(args, row, out, browser):
    key = row["sector"]
    folder = args.campaign/key
    source = folder/"package"
    patch = verified(source/"package.json", row["package"])
    survey = verified(folder/"survey/report.json", row["survey"])
    report = verified(folder/"review/report.json", row["review"])
    require(patch["review"] == row["review"] and patch["survey"] == report["survey"] == row["survey"]
            and report["sector"] == key and report["integration"] == args.revision, "Mixed campaign")
    tile, _, _, files, layers = pilot.prepare(args.root, args.revision, key)
    frames = validated(survey, args.revision, tile, args.frames)
    scene = mount(source, row["package"], args.revision, tile, files, layers)
    check_edits(args.root, tile, report, patch, frames, source/"near.glb")
    comparisons = replay(browser, scene, frames, folder/"review")
    if any(r["mae"] > .15 or r["changedFraction"] > .005 for r in comparisons):
        return dict(sector=key, status="render-mismatch", views=comparisons)
    dest = out/key
    dest.mkdir()
    for name in ["package.json", *patch["assets"]]:
        shutil.copyfile(source/name, dest/name)
    # Reload the actual distribution files. Rollback simply selects the original lists.
    mount(dest, row["package"], args.revision, tile, files, layers)
    return dict(sector=key, status="applied", views=comparisons, package=row["package"],
                accepted=report["accepted"])


def summarize(folder, survey, rows):
    """Use paired observations, including tracks that later failed the stability screen."""
    decisions, classes, reasons = Counter(), Counter(), Counter()
    before, after, count = 0., 0., 0
    frames, observations, held_facades = 0, 0, 0
    registration, alignment, coverage = Counter(), Counter(), Counter()
    for row, output in zip(survey["results"], rows, strict=True):
        if row["status"] == "no-coverage":
            continue
        key = row["sector"]
        source = verified(folder/key/"survey/report.json", row["survey"])
        report = verified(folder/key/"review/report.json", row["review"])
        require(source["sector"] == report["sector"] == key and source["revision"] == report["survey"]
                and source["integration"] == report["integration"] == survey["integration"], "Mixed sources")
        held_facades += len(report.get("heldFacades", {}).get("walls", []))
        frames += len(source["frames"])
        observations += source["location"]["observations"]
        coverage.update(source.get("frontage", {}))
        for frame in source["frames"]:
            if isinstance(frame, dict) and "calibration" in frame:
                trial = frame["calibration"]
                registration["evaluated"] += int("beforePx" in trial)
                registration["applied"] += int(trial["applied"])
        for track in source["location"]["landmarks"]:
            fit = track["refinement"]
            if "alignment" in track:
                alignment[track["alignment"]["reason"]] += 1
            reasons[fit["reason"]] += 1
            n = len(track["support"])
            before += n*fit["initialRmsPx"]**2
            after += n*track["rmsPx"]**2
            count += n
        for edit in report["decisions"]:
            decisions[edit["decision"]] += 1
            if edit["id"] in output.get("accepted", []):
                classes[edit["kind"]] += 1
    require(frames, "Empty campaign")
    extra = {}
    if registration:
        extra = dict(registration=registration, alignment=alignment, frontage=coverage)
    return dict(frames=frames, observations=observations, tracks=sum(reasons.values()), heldFacades=held_facades,
                **extra,
                supportObservations=count, stability=reasons, decisions=decisions, applied=classes,
                initialRmsPx=(before/count)**.5 if count else None, finalRmsPx=(after/count)**.5 if count else None)


def build(args):
    from playwright.sync_api import sync_playwright
    manifest = verified(args.root/"integration.json", args.revision)
    survey = verified(args.campaign/"campaign.json", args.campaign_revision)
    args.frames = survey["framesPerSector"]
    keys = plan(manifest, args.sectors, args.frames)
    require(survey["kind"] == "regional-reconstruction-campaign" and survey["complete"]
            and survey["integration"] == args.revision and survey["sectors"] == keys
            and keys == [r["sector"] for r in survey["results"]], "Unexpected campaign")
    require(not args.out.exists(), "Use a new map destination")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    rows = []
    with tempfile.TemporaryDirectory(dir=args.out.parent) as tmp, sync_playwright() as pw:
        out = Path(tmp)/"map"
        out.mkdir()
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),
                                     args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
        for row in survey["results"]:
            if row["status"] == "packaged":
                rows.append(deliver(args, row, out, browser))
            else:
                require(row["status"] in ("no-coverage", "unchanged") and not row.get("package")
                        and not row.get("accepted"), "Invalid unchanged sector")
                rows.append(dict(sector=row["sector"], status=row["status"]))
            logging.info("%s %s", row["sector"], rows[-1]["status"])
        browser.close()
        index = seal(dict(kind="regional-near-map", schemaVersion=1, inspectionOnly=True,
                          integration=args.revision, campaign=args.campaign_revision, results=rows,
                          summary=summarize(args.campaign, survey, rows)))
        atomic(out/"map.json", index)
        out.rename(args.out)
    logging.info("Map revision %s", index["revision"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("root", "campaign", "out"):
        parser.add_argument("--"+flag, type=Path, required=True)
    for flag in ("revision", "campaign-revision", "sectors"):
        parser.add_argument("--"+flag, required=True)
    build(parser.parse_args())
