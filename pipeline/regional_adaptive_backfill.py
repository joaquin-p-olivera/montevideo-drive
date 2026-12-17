"""Reacquire reviewed single-view gains, then publish from numerical receipts only."""
import argparse
from collections import defaultdict
from dataclasses import dataclass
import logging
import os
from pathlib import Path
import tempfile

import numpy as np

import regional_adaptive as adaptive
import regional_adaptive_recovery as recovery
import regional_adaptive_resampling as retry
import regional_adaptive_review as review
import regional_adaptive_views as views
import regional_archive
import regional_campaign as campaign
import regional_facades
import regional_fronts
import regional_mapillary as survey
import regional_revisit as revisit
import regional_revisit_audit as audit
from regional_world import read, require


# The retry digest binds the comparison, image IDs, support counts and decisions.
# Only gains independently rechecked in #201 are approved for reacquisition.
SOURCES = {
    "49944692613": ("ea80203c9693b3dde147fb2eb5eb3f34781d19d59f3c5fc58a56716c9b1edc84", "49962062877"),
    "49946492253": ("28bebd1f4788f1e5ece3de24eefac86205cb3a0b1101f08a68fab830b23fd98c", "49962067226"),
}


@dataclass(frozen=True)
class Task:
    run: str
    verified: str
    sid: str
    selected: dict
    sector: dict
    archived: dict


def prepare(folder, prior, targets):
    """Exclude already measured walls even if the historical verdict was favorable."""
    history = revisit.excluded_images(prior)
    known = {w["wallId"] for w in prior["walls"]}
    tasks, seen = [], set()
    for run, (expected, verified) in SOURCES.items():
        source = folder/run
        paired = review.sealed(source/"comparison.json")
        archived = review.sealed(source/"resampling.json")
        index = review.sealed(source/"index"/"index.json")
        require(archived["revision"] == expected and index["revision"] == paired["index"]
                and index["worldRevision"] == prior["worldRevision"], "Wrong historical source")
        for sid, group in sorted(review.gains(paired, archived).items()):
            require(seen.isdisjoint(group), "Duplicate historical target")
            seen.update(group)
            pending = {wid: keys for wid, keys in group.items() if wid not in known}
            if not pending:
                continue
            require(pending.keys() <= targets[sid] and all(keys <= history for keys in pending.values()),
                    "Historical wall or image outside current survey")
            tasks.append(Task(run, verified, sid, pending, paired["sectors"][sid], archived["sectors"][sid]))
    return tasks


def acquire(world, tiles, owners, tasks, token):
    """A changed projection or failed color check invalidates the whole import."""
    votes = {}
    for task in tasks:
        results, rows = review.remeasure(world, tiles, owners, task.sid, task.selected,
                                         task.sector, task.archived, token)
        require(results == dict.fromkeys(task.selected, "measured"), f"Recheck failed in {task.run}/{task.sid}")
        for wid in task.selected:
            votes[wid] = rows[wid]["votes"]
    return votes


def validate(tasks, votes):
    expected = {wid for task in tasks for wid in task.selected}
    require(votes.keys() == expected, "Incomplete recovery evidence")
    for task in tasks:
        for wid in task.selected:
            support, anchor = retry.vote_support(task.sector["walls"][wid], task.archived[wid]["views"])
            retry.validate_votes(votes[wid], support, anchor)
            require(retry.assess(votes[wid])[0] == "measured", "Rejected historical color")


def merge(world, tiles, owners, prior, tasks, votes):
    """Retain last-pass diagnostics and rebuild building representatives in affected sectors."""
    validate(tasks, votes)
    previous = survey.previous(prior, prior["worldRevision"], owners)
    groups = defaultdict(dict)
    for task in tasks:
        for wid in task.selected:
            groups[task.sid][wid] = {"sourceRun": task.run, "reviewRun": task.verified, "votes": votes[wid]}
    walls = [w for w in prior["walls"] if owners[w["buildingId"]][0]["owner"] not in groups]
    buildings = [b for b in prior["buildings"] if owners[b["buildingId"]][0]["owner"] not in groups]
    reports = {t["tile"]: dict(t) for t in prior["tiles"]}
    details = {}
    for sid, group in sorted(groups.items()):
        tile = tiles[sid]
        ids, segments, scene = survey.context(world, tiles, owners, tile)
        observations = {}
        for k, segment in enumerate(segments):
            bid = ids[segment[0]]
            if owners[bid][0]["owner"] != sid:
                continue
            wid = survey.wall_key(bid, segment)
            if wid in group:
                observations[k] = [dict(v, chroma=np.asarray(v["chroma"]),
                                        date=recovery.capture_day(v["captured_at"])) for v in votes[wid]]
        require(len(observations) == len(group), "Unmatched historical geometry")
        roads = survey.road_index(world, tiles, tile)
        updated, rows = survey.export_rows(ids, segments, observations, owners, roads, scene[-1], previous[sid])
        by_id = {w["wallId"]: w for w in updated}
        for k, samples in observations.items():
            wid = survey.wall_key(ids[segments[k][0]], segments[k])
            wall = by_id[wid]
            _, estimate = retry.assess(votes[wid])
            require(wall["frontage"] == "likely-street" and all(wall[key] == val for key,val in estimate.items()),
                    "Replayed wall differs from reviewed samples")
            details[wid] = {"material": views.material(samples, wall["estimatedMaterial"]), "recovery": group[wid]}
        walls.extend(updated)
        buildings.extend(rows)
        reports[sid].update(acceptedSegments=len(updated), matchedBuildings=len(rows),
                            likelyStreet=sum(w["frontage"] == "likely-street" for w in updated))
    result = dict(prior, walls=walls, buildings=buildings, tiles=list(reports.values()), priorRevision=prior["revision"])
    result.pop("revision")
    result = campaign.seal(result)
    survey.previous(result, prior["worldRevision"], owners)
    require(details.keys() == votes.keys() and len(walls) == len(prior["walls"]) + len(votes)
            and revisit.excluded_images(result) == revisit.excluded_images(prior), "Non-additive recovery")
    return result, details


def publish(args, tiles, owners, prior, before, tasks, receipt):
    require(receipt["base"] == prior["revision"] and receipt["sources"] == {k:v[0] for k,v in SOURCES.items()},
            "Stale recovery receipt")
    result, details = merge(args.world, tiles, owners, prior, tasks, receipt["votes"])
    old = review.sealed(args.seed/"details.json")
    require(old["review"]["index"] == before["revision"] and old["walls"].keys().isdisjoint(details)
            and old["walls"].keys() <= {w["wallId"] for w in prior["walls"]}, "Incompatible details")
    require(not args.out.exists(), "Choose a fresh output directory")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out.parent) as tmp:
        dest = Path(tmp)/"output"
        campaign.atomic(dest/"observations.json", result)
        after, _ = regional_fronts.build(args.world, args.revision, args.cache, dest/"index", result)
        evidence = audit.audit(prior, dest)
        require({item["id"] for item in evidence["items"] if item["new"]} == details.keys(),
                "Missing recovered street tint")
        changed = {task.sid for task in tasks}
        original = {t["id"]: t for t in before["tiles"]}
        for tile in after["tiles"]:
            prev = original[tile["id"]]
            require(tile["fronts"] == prev["fronts"] and tile["measuredTints"] >= prev["measuredTints"]
                    and (tile["id"] in changed or tile == prev), "Street coverage regression")
        summary = {"kind": "historical-recovery", "index": after["revision"], "worldRevision": args.revision,
                   "before": before["totals"], "after": after["totals"], "recovered": sorted(details),
                   "receipt": receipt["revision"], "tintConfidence": evidence["tintConfidence"]}
        campaign.atomic(dest/"details.json", campaign.seal({"review": summary, "walls": {**old["walls"], **details}}))
        campaign.atomic(dest/"evidence.json", evidence)
        campaign.atomic(dest/"recovery.json", receipt)
        _, plan, _ = adaptive.queue(dest/"index", result, tiles, args.revision, 24, 96, 12)
        campaign.atomic(dest/"queue.json", plan)
        dest.rename(args.out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["plan", "acquire", "publish"])
    for name in ("world", "seed", "prior", "archives", "cache", "receipt", "out"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--revision", required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    regional_archive.verify_world(args.world, args.revision)
    world = read(args.world/"world.json")
    tiles = {t["id"]: t for t in world["tiles"]}
    prior = review.sealed(args.prior)
    before, _, targets = adaptive.queue(args.seed/"index", prior, tiles, args.revision, 24, 96, 12)
    tasks = prepare(args.archives, prior, targets)
    logging.info("Pending historical walls: %d", sum(len(task.selected) for task in tasks))
    if args.action == "plan":
        return
    require(tasks, "No pending gains, keep the current input run")
    owners = regional_facades.owned(world, args.world)
    if args.action == "acquire":
        token = os.environ.pop("MAPILLARY_ACCESS_TOKEN", None)
        require(token and not args.receipt.exists(), "Missing credential or existing receipt")
        votes = acquire(args.world, tiles, owners, tasks, token)
        validate(tasks, votes)
        campaign.atomic(args.receipt, campaign.seal({"base": prior["revision"], "votes": votes,
                        "sources": {k:v[0] for k,v in SOURCES.items()}}))
    else:
        publish(args, tiles, owners, prior, before, tasks, review.sealed(args.receipt))


if __name__ == "__main__":
    main()
