"""Carry verified wall measurements forward across a frozen city expansion."""
import argparse
import logging
from pathlib import Path
import tempfile

import facade_photos
import regional_archive
import regional_campaign as campaign
import regional_facades
import regional_fronts
import regional_mapillary as survey
from regional_world import encoded, read, require


def verify_extension(before, after):
    old = {t["id"]: t for t in before["tiles"]}
    new = {t["id"]: t for t in after["tiles"]}
    require(len(old) == len(before["tiles"]) and len(new) == len(after["tiles"])
            and old.keys() < new.keys(), "Expected a strict territorial extension")
    regions = {r["id"]: r["revision"] for r in after["regions"]}
    require(all(regions.get(r["id"]) == r["revision"] for r in before["regions"]),
            "A prior region was replaced")
    for sid, tile in old.items():
        for key in ("index", "bounds", "origin", "assets", "metadata", "buildingIds", "coverage"):
            require(tile[key] == new[sid][key], f"Changed {key} in {sid}")
    return old, new


def migrate(before, after, observations, owners):
    old, new = verify_extension(before, after)
    measured = survey.previous(observations, before["revision"], owners)
    reports = {r["tile"]: r for r in observations["tiles"]}
    require(len(reports) == len(observations["tiles"]) and measured.keys() <= reports.keys() <= old.keys(),
            "Invalid surveyed owner set")
    ids = set()
    for sid, stats in reports.items():
        walls = measured.get(sid, [])
        bids = {w["buildingId"] for w in walls}
        require(bids <= set(old[sid]["buildingIds"]) and stats["acceptedSegments"] == len(walls)
                and stats["matchedBuildings"] == len(bids), "Owner or measurement count changed")
        ids.update(bids)
        # Measurements also include side and rear walls excluded by the street index.
        # Check all endpoints against the original segmentation rule.
        keys = {survey.wall_key(bid, segment) for bid in bids
                for segment in facade_photos.walls([owners[bid][1]])}
        require(all(w["wallId"] in keys for w in walls), "Wall absent from owner footprint")
    rows = observations["buildings"]
    require(len(rows) == len(ids) and {r["buildingId"] for r in rows} == ids,
            "Incomplete building evidence")
    for row in rows:
        bid = row["buildingId"]
        record, poly = owners[bid]
        require(row["footprint"] == bid and row["padron"] == record["parcel"]
                and [row["x"], row["y"]] == [round(poly.centroid.x, 3), round(poly.centroid.y, 3)],
                "Building evidence does not match its parcel")
    body = {k: v for k, v in observations.items() if k != "revision"}
    body.update(worldRevision=after["revision"], priorRevision=observations["revision"],
                extension={"fromWorld": before["revision"], "fromMeasurements": observations["revision"],
                           "newTiles": sorted(new.keys()-old.keys())})
    return campaign.seal(body)


def extend(args):
    for root, revision in ((args.previous, args.previous_revision), (args.world, args.revision)):
        regional_archive.verify_world(root, revision)
    old, new = (read(p/"world.json") for p in (args.previous, args.world))
    observations = read(args.observations)
    owners = regional_facades.owned(new, args.world)
    migrated = migrate(old, new, observations, owners)
    require(not args.out.exists(), "Choose a new destination")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out.parent) as temp:
        folder = Path(temp)/"extension"
        folder.mkdir()
        index, reused = regional_fronts.build(args.world, args.revision, args.cache, folder/"index", migrated,
                                               generation=getattr(args, "generation", None))
        tiles = {t["id"]: t for t in new["tiles"]}
        plan = campaign.campaign(index, migrated, tiles, args.revision, args.limit)
        pending = campaign.pending(plan)
        added = set(migrated["extension"]["newTiles"])
        expected = {t["id"] for t in index["tiles"] if not t["surveyed"] and t["missingPhotos"]}
        require(len(pending) == len(expected) and set(pending) == expected, "Incomplete campaign queue")
        report = {"source": migrated["extension"], "worldRevision": args.revision,
                  "indexRevision": index["revision"], "observationRevision": migrated["revision"],
                  "observationsRetained": len(migrated["walls"]), "priorSurveys": len(migrated["tiles"]),
                  "totals": index["totals"], "batches": len(plan["batches"]),
                  "pending": len(pending), "newPending": len(added & expected),
                  "newWithoutTargets": sorted(added-expected), "maxSelections": len(pending)*args.limit}
        for name, data in (("observations", migrated), ("campaign", plan), ("extension", report)):
            (folder/(name+".json")).write_bytes(encoded(data))
        logging.info("Reused %d sectors, %d pending, totals %s", reused, len(pending), index["totals"])
        folder.rename(args.out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("previous", "world", "observations", "cache", "out"):
        parser.add_argument("--"+field, type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--previous-revision", required=True)
    parser.add_argument("--limit", type=int, default=24)
    logging.basicConfig(level=logging.INFO)
    extend(parser.parse_args())
