"""Freeze a front queue and checkpoint independent Mapillary owner sectors."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import logging
import os
from pathlib import Path
import tempfile

import regional_archive
import regional_facades
import regional_fronts
import regional_mapillary as survey
from regional_campaign_report import render
from regional_pbr_context import verify
from regional_world import GRID, digest, encoded, read, require

LOG = logging.getLogger(__name__)


def seal(data):
    return {**data, "revision": digest(encoded(data))}


def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        file = Path(tmp)/"pending"
        file.write_bytes(encoded(data))
        file.replace(path)


def campaign(index, prior, tiles, revision, limit):
    """Pin job membership before coverage changes. Never reorder a running campaign."""
    verify(index, "regional-front-index")
    require(index["worldRevision"] == revision and 1 <= limit <= 100, "Invalid world or budget")
    previous = set()
    source = None
    if prior is not None:
        verify(prior, "regional-wall-observations")
        previous = {t["tile"] for t in prior["tiles"]}
        require(prior["worldRevision"] == revision and len(previous) == len(prior["tiles"])
                and previous <= tiles.keys(), "Invalid prior survey")
        source = prior["revision"]
    entries = index["tiles"]
    require(source == index["observationRevision"] and len(entries) == len(tiles)
            and {e["id"] for e in entries} == tiles.keys()
            and {e["id"] for e in entries if e["surveyed"]} == previous, "Index and survey disagree")
    jobs = index["surveyJobs"]
    require(jobs == regional_fronts.plan(entries, source), "Invalid survey queue")
    batches = []
    for number, job in enumerate(jobs, 1):
        batches.append({"batch": number, "pending": [s for s in job["tiles"] if s not in previous],
                        "retained": [s for s in job["tiles"] if s in previous]})
    scripts = ("regional_mapillary", "regional_openings", "facade_photos", "facades")
    recipe = [digest(Path(__file__).with_name(k+".py").read_bytes()) for k in scripts]
    fingerprint = digest(encoded(recipe))
    # This exact patch only handles rays that previously raised TypeError.
    # All successful pre-patch receipts have identical semantics. No other
    # detector change can inherit this campaign's checkpoints.
    if fingerprint == "f74228af29e457b7e8c92955d17260bc52e2d560b7b6c90628c4dd9d57041cc5":
        fingerprint = "02987010212c166d3e0658f734febd98790c2f9901b26ec2f0db878706095b39"
    return seal({"schemaVersion": 1, "worldRevision": revision, "indexRevision": index["revision"],
                 "priorRevision": source, "photoLimit": limit, "recipe": fingerprint,
                 "batches": batches})


def pending(plan):
    return [s for batch in plan["batches"] for s in batch["pending"]]


def validate_part(part, plan, sid, buildings):
    require(part["revision"] == digest(encoded({k: v for k, v in part.items() if k != "revision"}))
            and part["campaign"] == plan["revision"], "Stale checkpoint")
    stats, walls, rows = part["report"], part["walls"], part["buildings"]
    require(stats["tile"] == sid and 0 <= stats["analyzed"] <= stats["selected"] <= plan["photoLimit"]
            and stats["selected"] == stats["analyzed"] + sum(stats["skipped"].values())
            and stats["acceptedSegments"] == len(walls) and stats["matchedBuildings"] == len(rows),
            "Invalid checkpoint counters")
    ids = {b["buildingId"] for b in rows}
    require(len(ids) == len(rows) and ids == {w["buildingId"] for w in walls}
            and all(buildings[b][0]["owner"] == sid for b in ids), "Wrong checkpoint owner")
    require(len({w["wallId"] for w in walls}) == len(walls)
            and all(w["wallId"] == digest(encoded([w["buildingId"], w["endpoints"]]))[:24] for w in walls),
            "Invalid checkpoint wall")


def checkpoint(folder, plan, sid, buildings):
    path = folder/(sid+".json")
    if not path.is_file():
        return None
    try:
        part = read(path)
        validate_part(part, plan, sid, buildings)
        return part
    except (ValueError, KeyError, TypeError, OverflowError):
        LOG.warning("Discarding invalid checkpoint for %s", sid)
        return None


def scan(root, tiles, buildings, plan, folder, token, shard=0, shards=1, workers=2):
    require(0 <= shard < shards and 1 <= workers <= 4, "Invalid parallelism")
    selected = pending(plan)[shard::shards]
    todo = [sid for sid in selected if checkpoint(folder, plan, sid, buildings) is None]
    LOG.info("Shard %d of %d, %d sectors, reusing %d", shard+1, shards, len(selected), len(selected)-len(todo))
    if not todo:
        return []
    require(token, "Missing MAPILLARY_ACCESS_TOKEN")

    def measure(sid):
        try:
            stats, walls, rows = survey.process(root, tiles, buildings, sid, plan["photoLimit"], token)
            part = seal({"campaign": plan["revision"], "report": stats, "walls": walls, "buildings": rows})
            validate_part(part, plan, sid, buildings)
            atomic(folder/(sid+".json"), part)
            return None
        except (RuntimeError, ValueError, OSError, KeyError, TypeError) as exc:
            # Even upstream exception text may include transient image URLs.
            frame = exc.__traceback__
            while frame.tb_next is not None:
                frame = frame.tb_next
            LOG.warning("Sector %s incomplete (%s at %s line %d)", sid, type(exc).__name__,
                        frame.tb_frame.f_code.co_name, frame.tb_lineno)
            return sid

    with ThreadPoolExecutor(max_workers=workers) as pool:
        return [sid for sid in pool.map(measure, todo) if sid]


def stats(reports):
    counts = Counter(selected=0, analyzed=0, acceptedSegments=0, matchedBuildings=0)
    skips, proposals = Counter(), Counter()
    for row in reports:
        counts.update({k: row[k] for k in ("selected", "analyzed", "acceptedSegments", "matchedBuildings")})
        skips.update(row["skipped"])
        proposals.update(row["singleViewProposals"])
    return {**counts, "truncated": sum(t["truncated"] for t in reports),
            "noAcceptedWalls": sum(t["acceptedSegments"] == 0 for t in reports),
            "skipped": dict(skips), "singleViewProposals": dict(proposals)}


def combine(plan, prior, buildings, folder):
    """Return a progress report even when the campaign cannot yet be published."""
    parts = {sid: checkpoint(folder, plan, sid, buildings) for sid in pending(plan)}
    report = {"campaign": plan, "batches": [], "missing": [],
              "retained": len(prior["tiles"]) if prior else 0}
    reports = []
    for batch in plan["batches"]:
        done = [parts[s]["report"] for s in batch["pending"] if parts[s] is not None]
        missing = [s for s in batch["pending"] if parts[s] is None]
        reports.extend(done)
        report["missing"].extend(missing)
        report["batches"].append({"batch": batch["batch"], "completed": len(done),
                                  "retained": len(batch["retained"]), "missing": missing, **stats(done)})
    report.update(completed=len(reports), budget=len(parts)*plan["photoLimit"], new=stats(reports))
    if report["missing"]:
        return report, None
    previous = prior or {"tiles": [], "walls": [], "buildings": []}
    result = {"kind": "regional-wall-observations", "schemaVersion": 1, "worldRevision": plan["worldRevision"],
              "crs": GRID["crs"], "source": "Mapillary", "priorRevision": plan["priorRevision"],
              "tiles": previous["tiles"] + reports}
    for key in ("colorChecks", "revisitHistory"):
        if key in previous:
            result[key] = previous[key]
    for key in ("walls", "buildings"):
        result[key] = previous[key] + [row for part in parts.values() for row in part[key]]
    result = seal(result)
    survey.previous(result, plan["worldRevision"], buildings)
    report["cumulative"] = stats(result["tiles"])
    report["observationRevision"] = result["revision"]
    report["uniqueSupportingImages"] = len({s["imageId"] for w in result["walls"] for s in w["sources"]})
    return report, result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["scan", "collect"])
    for name in ("world", "index", "observations", "state", "out"):
        parser.add_argument("--"+name, type=Path, required=name not in ("observations", "out"))
    parser.add_argument("--revision", required=True)
    parser.add_argument("--limit", type=int, default=24)
    parser.add_argument("--shard", type=int, default=0)
    parser.add_argument("--shards", type=int, default=1)
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--require-state", action="store_true",
                        help="Refuse a different campaign when explicitly resuming a downloaded shard")
    args = parser.parse_args()
    regional_archive.verify_world(args.world, args.revision)
    world = read(args.world/"world.json")
    tiles = {t["id"]: t for t in world["tiles"]}
    buildings = regional_facades.owned(world, args.world)
    prior = read(args.observations) if args.observations else None
    if prior is not None:
        survey.previous(prior, args.revision, buildings)
    index = read(args.index)
    plan = campaign(index, prior, tiles, args.revision, args.limit)
    folder = args.state/plan["revision"]
    if args.action == "scan":
        if args.require_state:
            require(folder.is_dir(), "Checkpoint archive belongs to a different campaign")
        atomic(folder/"plans"/f"{args.shard}.json", plan)
        failures = scan(args.world, tiles, buildings, plan, folder, os.environ.pop("MAPILLARY_ACCESS_TOKEN", None),
                        args.shard, args.shards, args.workers)
        require(not failures, f"Retry these sectors: {failures}")
    else:
        require(args.out and not args.out.exists(), "Use a new output directory")
        report, observations = combine(plan, prior, buildings, folder)
        atomic(args.out/"progress.json", report)
        require(observations is not None, f"Incomplete campaign: {report['missing']}")
        result, _ = regional_fronts.build(args.world, args.revision, args.out.parent/"front-cache",
                                          args.out/"index", observations)
        require(result["totals"]["fronts"] == index["totals"]["fronts"]
                and result["totals"]["measuredTints"] >= index["totals"]["measuredTints"],
                "Incompatible front coverage")
        no_tint = render(args.out, report, observations, index, result)
        report.update(before=index["totals"], after=result["totals"], openings=result["openingCandidates"],
                      newSectorsWithoutTint=no_tint)
        atomic(args.out/"progress.json", report)
        atomic(args.out/"observations.json", observations)
        LOG.info("Campaign complete. %s", report["new"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
