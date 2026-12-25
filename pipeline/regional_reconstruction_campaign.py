"""Run a bounded regional survey, review and reversible near-detail build."""
import argparse
from collections import Counter
import logging
import os
from pathlib import Path

from regional_campaign import atomic, seal
import regional_pilot as pilot
import regional_reconstruction as review
from regional_reconstruction_package import mount, publish, verified
from regional_world import index_of, read, require


def plan(manifest, sectors, frames):
    ids = [key.strip() for key in sectors.split(",")]
    require(1 <= len(ids) <= 12 and len(ids) == len(set(ids)) and 2 <= frames <= 16,
            "Expected up to twelve distinct sectors and 2-16 images per sector")
    for key in ids:
        index_of(key)
        require(key in manifest["sectors"], "Unknown campaign sector")
    return ids


def process(args, key, token, segment):
    folder = args.out/key
    photos = {}
    job = argparse.Namespace(**vars(args))
    job.sector, job.out = key, folder/"survey"
    try:
        pilot.run(job, token=token, segment=segment, photos=photos)
    except pilot.NoCoverage as error:
        logging.warning("%s held for missing views: %s", key, error)
        return dict(sector=key, status="no-coverage")
    job.evidence = job.out/"report.json"
    job.out = folder/"review"
    review.run(job, photos=photos)
    photos.clear()
    survey = read(job.evidence)
    report = read(job.out/"report.json")
    tile, _, _, files, layers = pilot.prepare(args.root, args.revision, key)
    revision = publish(folder/"package", survey, report, tile)
    if revision:
        mount(folder/"package", revision, args.revision, tile, files, layers)
    tracks = survey["location"]["landmarks"]
    return dict(sector=key, status="packaged" if revision else "unchanged", package=revision,
                survey=survey["revision"], review=report["revision"], selected=survey["selected"],
                frames=len(survey["frames"]), observations=survey["location"]["observations"],
                tracks=len(tracks), stable=sum(t["refinement"]["stable"] for t in tracks),
                held=len(report["held"]), accepted=len(report["accepted"]),
                decisions=Counter(d["decision"] for d in report["decisions"]))


def run(args):
    token = os.environ.pop("MAPILLARY_ACCESS_TOKEN", None)
    require(token, "Camera access required")
    manifest = verified(args.root/"integration.json", args.revision)
    ids = plan(manifest, args.sectors, args.frames)
    args.out.mkdir(parents=True)
    segment = pilot.vision.segmenter(args.model)
    results = []
    for key in ids:
        logging.info("Processing %s", key)
        row = process(args, key, token, segment)
        logging.info("Completed %s", row)
        results.append(row)
        atomic(args.out/"campaign.json", seal(dict(
            kind="regional-reconstruction-campaign", schemaVersion=1, inspectionOnly=True,
            integration=args.revision, sectors=ids, framesPerSector=args.frames,
            complete=len(results) == len(ids), results=results)))
    require(any(row.get("frames") for row in results), "No usable views in campaign")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("root", "model", "out"):
        parser.add_argument("--"+flag, type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--sectors", required=True)
    parser.add_argument("--frames", required=True, type=int)
    run(parser.parse_args())
