"""Plan disjoint regional wall batches, then recognize calibrated Mapillary pairs in memory."""
import argparse
from collections import Counter
from datetime import date
from itertools import combinations
import logging
import math
import os
from pathlib import Path

import numpy as np

import regional_architecture_model as clip
import regional_completion
import regional_facade_ai as ai
import regional_facade_ai_rectified as rectified
from regional_architecture_benchmark import configuration
from regional_campaign import atomic, seal
from regional_pbr_context import verify
from regional_pbr_survey import frames
from regional_world import GRID, digest, read, require

BATCH = 8


def dated_sources(wall):
    sources = {}
    for source in wall["sources"]:
        key = source["imageId"]
        stamp = source["capturedDateUTC"]
        if not stamp:
            continue
        require(key.isascii() and key.isdigit() and sources.get(key, stamp) == stamp, "Invalid source identity")
        sources[key] = stamp
    pairs = [(max(sources[a], sources[b]), a, b) for a,b in combinations(sorted(sources), 2)
             if abs((date.fromisoformat(sources[a])-date.fromisoformat(sources[b])).days) <= 90]
    if not pairs:
        return {}
    # Prefer a recent pair, then a third view sharing one of its dates within 90 days.
    _, first, second = max(pairs)
    chosen = {first, second}
    for _, a, b in sorted(pairs, reverse=True):
        if (a in chosen) != (b in chosen):
            chosen.update((a, b))
            break
    return {key: sources[key] for key in sorted(chosen)}


def plan(folder, observations):
    index, _, tiles = regional_completion.load(folder)
    verify(observations, "regional-wall-observations")
    require(observations["revision"] == index["observationRevision"]
            and observations["worldRevision"] == index["worldRevision"], "Stale observations")
    measured = {w["wallId"]: w for w in observations["walls"]}
    require(len(measured) == len(observations["walls"]), "Duplicate observations")
    counts = Counter(sectors=len(tiles))
    jobs = []
    for sid, rows in sorted(tiles.items()):
        eligible = []
        for row in rows:
            for front in row["fronts"]:
                if "appearance" not in front:
                    counts["noMeasurement"] += 1
                    continue
                wid = front["wallId"]
                wall = measured[wid]
                require(wall["buildingId"] == row["id"] and wall["endpoints"] == front["endpoints"]
                        and wall["frontage"] == "likely-street", "Mismatched measurement")
                sources = dated_sources(wall)
                if not sources:
                    counts["noDatedPair"] += 1
                    continue
                eligible.append(dict(wallId=wid, buildingId=row["id"], sources=sources))
        eligible.sort(key=lambda w: (-len(w["sources"]), w["buildingId"], w["wallId"]))
        counts["eligible"] += len(eligible)
        counts["eligibleSectors"] += bool(eligible)
        for i in range(0, len(eligible), BATCH):
            batch = eligible[i:i+BATCH]
            jobs.append(dict(tile=sid, walls=batch, frames=len({k for w in batch for k in w["sources"]})))
    require(counts["eligible"]+counts["noDatedPair"] == index["totals"]["measuredTints"], "Invalid queue totals")
    # Priority is independent of the geographic order in the source archive.
    jobs.sort(key=lambda j: (-len(j["walls"]), j["frames"], j["tile"], j["walls"][0]["wallId"]))
    return seal(dict(kind="architecture-queue", schemaVersion=1, crs=GRID["crs"], worldRevision=index["worldRevision"],
                     indexRevision=index["revision"], observationRevision=observations["revision"],
                     counts=counts, jobs=jobs))


def scope(folder, queue, job):
    """Project only source IDs verified against this index and observation revision."""
    sid = job["tile"]
    wanted = {w["wallId"]: w for w in job["walls"]}
    index = read(folder/"index.json")
    verify(index, "regional-front-index")
    entry = next(t for t in index["tiles"] if t["id"] == sid)
    path = folder/(sid+".json")
    require(index["revision"] == queue["indexRevision"] and digest(path.read_bytes()) == entry["sha256"],
            "Changed wall geometry")
    tile = read(path)
    walls, measurements = [], []
    for row in tile["buildings"]:
        heights = regional_completion.common_heights(row["fronts"])
        for front in row["fronts"]:
            wid = front["wallId"]
            if wid not in wanted:
                continue
            src = wanted[wid]
            require(src["buildingId"] == row["id"] and "appearance" in front, "Wrong owner")
            walls.append(dict(front, buildingId=row["id"], baseLocal=[0, front["baseM"], 0],
                              sizeM=[regional_completion.width(front), heights[wid]]))
            measurements.append(dict(wallId=wid, sources=[dict(imageId=k, capturedDateUTC=v)
                                                          for k,v in src["sources"].items()]))
    require(len(walls) == len(wanted) == len(job["walls"]), "Missing survey target")
    common = dict(schemaVersion=1, crs=GRID["crs"], worldRevision=queue["worldRevision"])
    subset = seal(dict(common, kind="regional-wall-observations", parentRevision=queue["observationRevision"],
                       walls=measurements))
    lab = seal(dict(common, kind="regional-facade-lab", observationRevision=subset["revision"],
                    tiles=[dict(id=sid, bounds=tile["bounds"], walls=walls)]))
    return lab, subset


def fuse(group, classifier, detector):
    """A single crop or a second crop of the same image cannot corroborate a facade."""
    candidates = [v for v in group if v["mask"].mean() >= .5 and min(v["mask"].shape) >= 48]
    views = rectified.choose_views(candidates)
    if not views:
        return dict(status="insufficient-views", views=[], details=[])
    votes = []
    for view in views:
        rgb = view["rgb"]
        vote = classifier(rgb)
        view["hits"] = rectified.unpack(view, (0, 0), detector(rgb))
        votes.append(dict(imageId=view["id"], date=view["date"].isoformat(),
                          coverage=round(float(view["mask"].mean()), 4), classification=vote,
                          localized=len(view["hits"])))
    pairs = []
    for i, j in combinations(range(len(views)), 2):
        a, b = views[i], views[j]
        shared = a["mask"] & b["mask"]
        overlap = float(np.mean(shared))
        if not ai.independent(a,b) or overlap < .5 or np.array_equal(a["rgb"][shared], b["rgb"][shared]):
            continue
        pairs.append((overlap, i, j))
    result = dict(status="insufficient-overlap", views=votes, details=[])
    if not pairs:
        return result
    # Keep pair-specific support for localized features, even if the family is ambiguous.
    details = [dict(hit, sharedCoverage=round(overlap, 4))
               for overlap, i, j in pairs for hit in ai.consensus([views[i], views[j]])]
    for hit in sorted(details, key=lambda h: (-h["iou"]*h["minScore"], h["imageIds"])):
        if not any(ai.iou(hit["rectM"], other["rectM"]) > .35 for other in result["details"]):
            result["details"].append(hit)
    families = {v["classification"]["family"] for v in votes} - {None}
    result["status"] = "conflict" if len(families) > 1 else "uncertain"
    if len(families) != 1:
        return result
    family, = families
    for overlap, i, j in sorted(pairs, reverse=True):
        if all(votes[k]["classification"]["family"] == family and views[k]["mask"].mean() >= .70 for k in (i,j)):
            result.update(status="candidate", family=family, imageIds=[views[k]["id"] for k in (i,j)],
                          overlap=round(overlap, 4), baselineM=round(math.dist(views[i]["xy"], views[j]["xy"]), 3))
            break
    return result


def run(root, folder, queue, number, token, classifier, detector):
    require(1 <= number <= len(queue["jobs"]), "Invalid batch")
    job = queue["jobs"][number-1]
    lab, sources = scope(folder, queue, job)
    counts = Counter()
    stream = frames(root, lab, sources, token, counts)
    groups = rectified.collect(stream, counts)
    results = {}
    for row in job["walls"]:
        wid = row["wallId"]
        results[wid] = dict(fuse(groups.get(wid, []), classifier, detector), buildingId=row["buildingId"])
    counts.update(r["status"] for r in results.values())
    return seal(dict(kind="architecture-observations", schemaVersion=1, crs=GRID["crs"],
                     inspectionOnly=True, queueRevision=queue["revision"], batch=number, tile=job["tile"],
                     configuration=configuration(), counts=counts, walls=results))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("index", "observations", "out"):
        parser.add_argument("--"+name, type=Path, required=True)
    for name in ("clip", "dino", "world"):
        parser.add_argument("--"+name, type=Path)
    parser.add_argument("--batch", type=int, help="One-based queue position. Omit for offline planning.")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    require(not args.out.exists(), "Choose a fresh output")
    queue = plan(args.index, read(args.observations))
    logging.info("Queue %s across %d batches", queue["counts"], len(queue["jobs"]))
    if args.batch is None:
        atomic(args.out, queue)
    else:
        token = os.environ.pop("MAPILLARY_ACCESS_TOKEN", "")
        require(1 <= args.batch <= len(queue["jobs"]), "Invalid batch")
        require(token and args.world and args.clip and args.dino, "Live recognition requires both models, world and token")
        result = run(args.world, args.index, queue, args.batch, token, clip.Classifier(args.clip), ai.Detector(args.dino))
        atomic(args.out, result)
        logging.info("Batch %d %s", args.batch, result["counts"])
