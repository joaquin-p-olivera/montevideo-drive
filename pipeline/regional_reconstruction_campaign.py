"""Run a bounded regional survey, review and reversible near-detail build."""
import argparse
from collections import Counter
import logging
import os
import shutil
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
    if getattr(args, "follow_up", None):
        row = args.prior_rows[key]
        if row["status"] != "no-coverage":
            survey = verified(args.follow_up/key/"survey/report.json", row["survey"])
            report = verified(args.follow_up/key/"review/report.json", row["review"])
            tile = pilot.prepare(args.root, args.revision, key)[0]
            review.validated(survey, args.revision, tile, 16)
            require(report["survey"] == survey["revision"] and report["sector"] == key
                    and report["integration"] == args.revision, "Different prior review")
            job.previous = survey, report
    checkpoint = getattr(args, "checkpoint", None)
    prior = checkpoint/key/"survey" if checkpoint else None
    if prior and (prior/"report.json").exists():
        # Only the interrupted sector may need to reacquire exact camera IDs.
        tile = pilot.prepare(args.root, args.revision, key)[0]
        frames = review.validated(read(prior/"report.json"), args.revision, tile, args.frames)
        terrain = review.survey.Terrain(args.root, [tile])
        photos = review.references(frames, tile, terrain, token, args.model, segment)
        shutil.copytree(prior, job.out)
    else:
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
                heldFacades=len(report.get("heldFacades", {}).get("walls", [])),
                held=len(report["held"]), accepted=len(report["accepted"]),
                decisions=Counter(d["decision"] for d in report["decisions"]))


def restore(args, ids):
    previous = verified(args.checkpoint/"campaign.json", args.checkpoint_revision)
    rows = previous["results"]
    require(previous["kind"] == "regional-reconstruction-campaign" and not previous["complete"]
            and previous["integration"] == args.revision and previous["sectors"] == ids
            and previous["framesPerSector"] == args.frames and len(rows) < len(ids)
            and [r["sector"] for r in rows] == ids[:len(rows)], "Different campaign checkpoint")
    for row in rows:
        key = row["sector"]
        if row["status"] == "no-coverage":
            continue
        folder = args.checkpoint/key
        source = verified(folder/"survey/report.json", row["survey"])
        report = verified(folder/"review/report.json", row["review"])
        require(report["sector"] == source["sector"] == key and report["survey"] == source["revision"]
                and report["integration"] == source["integration"] == args.revision, "Mixed checkpoint")
        if row["package"]:
            verified(folder/"package/package.json", row["package"])
        shutil.copytree(folder, args.out/key)
    atomic(args.out/"campaign.json", previous)
    logging.info("Reused %d completed sectors", len(rows))
    return rows


def run(args):
    token = os.environ.pop("MAPILLARY_ACCESS_TOKEN", None)
    require(token, "Camera access required")
    manifest = verified(args.root/"integration.json", args.revision)
    ids = plan(manifest, args.sectors, args.frames)
    args.out.mkdir(parents=True)
    require(bool(args.checkpoint) == bool(args.checkpoint_revision), "Missing checkpoint revision")
    if getattr(args, "follow_up", None):
        require(not args.checkpoint, "Cannot resume and revisit together")
        prior = verified(args.follow_up/"campaign.json", args.follow_up_revision)
        args.prior_rows = {row["sector"]: row for row in prior["results"]}
        require(prior["kind"] == "regional-reconstruction-campaign" and prior["complete"]
                and prior["integration"] == args.revision and set(ids) <= args.prior_rows.keys()
                and len(args.prior_rows) == len(prior["results"]), "Different revisit campaign")
    results = restore(args, ids) if args.checkpoint else []
    segment = pilot.vision.segmenter(args.model)
    for key in ids[len(results):]:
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
    parser.add_argument("--checkpoint", type=Path)
    parser.add_argument("--checkpoint-revision")
    parser.add_argument("--follow-up", type=Path)
    parser.add_argument("--follow-up-revision")
    parser.add_argument("--sectors", required=True)
    parser.add_argument("--frames", required=True, type=int)
    run(parser.parse_args())
