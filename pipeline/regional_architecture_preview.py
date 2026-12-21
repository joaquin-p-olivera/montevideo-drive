"""Apply paired visual evidence to a detached neighborhood inspection sample."""
import argparse
from collections import Counter, defaultdict
from copy import deepcopy
from datetime import date
import logging
from pathlib import Path
import tempfile

import regional_architecture_geometry as geometry
import regional_architecture_model as clip
import regional_architecture_views as recovery
import regional_facade_ai as ai
import regional_archive
import regional_completion
import regional_facades
import regional_fronts_preview as fronts
import regional_neighborhoods
from regional_architecture_benchmark import configuration
from regional_campaign import seal
from regional_pbr import export_tile
from regional_pbr_context import verify
from regional_world import GRID, VERTICAL, encoded, index_of, read, require


def validate(report, queue, index):
    verify(queue, "architecture-queue")
    verify(report, "architecture-observations")
    require(queue["indexRevision"] == index["revision"] and queue["observationRevision"] == index["observationRevision"]
            and queue["worldRevision"] == index["worldRevision"] and report["queueRevision"] == queue["revision"]
            and report["inspectionOnly"] is True and encoded(report["configuration"]) == encoded(configuration())
            and 1 <= report["batch"] <= len(queue["jobs"]), "Stale photo survey")
    job = queue["jobs"][report["batch"]-1]
    index_of(job["tile"])
    require(report["tile"] == job["tile"] and report["walls"].keys() == {w["wallId"] for w in job["walls"]},
            "Wrong batch")
    expansion = report.get("recovery", dict(budget=0, inventory={}))
    budget, inventory = expansion["budget"], expansion["inventory"]
    indexed = recovery.scheduled(job)
    require(type(budget) is int and len(inventory) <= budget <= recovery.MAX_EXTRA
            and not inventory.keys() & indexed.keys()
            and all(key.isascii() and key.isdigit() and recovery.anchored(date.fromisoformat(day), indexed)
                    for key, day in inventory.items()), "Invalid complementary inventory")
    for target in job["walls"]:
        record = report["walls"][target["wallId"]]
        views = {v["imageId"]:v for v in record["views"]}
        allowed = {**indexed, **inventory} if budget else target["sources"]
        require(len(views) <= (recovery.MAX_VIEWS if budget else 3)
                and record["buildingId"] == target["buildingId"] and len(views) == len(record["views"])
                and all(k in allowed and allowed[k] == v["date"] and .5 <= v["coverage"] <= 1
                        and recovery.anchored(date.fromisoformat(v["date"]), target["sources"])
                        and v["classification"] == clip.rank(v["classification"]["scores"])
                        for k,v in views.items()), "Unknown photo evidence")
        for vote in record["details"] + ([record] if record["status"] == "candidate" else []):
            ids = vote["imageIds"]
            require(len(ids) == len(set(ids)) == 2 and set(ids) <= views.keys()
                    and set(ids).intersection(target["sources"])
                    and 2 <= vote["baselineM"] <= 90.001, "Invalid camera pair")
            days = [views[k]["date"] for k in ids]
            require(abs((date.fromisoformat(days[0])-date.fromisoformat(days[1])).days) <= 90,
                    "Inconsistent capture dates")
            if vote is not record:
                require(record["status"] in ("candidate", "conflict", "uncertain")
                        and vote["dates"] == days and vote["status"] == "candidate"
                        and all(views[k]["localized"] > 0 for k in ids)
                        and vote["kind"] in ai.LIMITS and ai.plausible(vote["kind"], vote["rectM"])
                        and ai.MIN_SCORE[vote["kind"]] <= vote["minScore"] <= 1 and .45 <= vote["iou"] <= 1
                        and .50 <= vote["sharedCoverage"] <= min(views[k]["coverage"] for k in ids),
                        "Invalid detail support")
                continue
            require(set(ids) <= target["sources"].keys() and .50 <= vote["overlap"] <= 1 and vote["family"] is not None
                    and all(views[k]["coverage"] >= .70 and views[k]["classification"]["family"] == vote["family"]
                            for k in ids)
                    and all(v["classification"]["family"] in (None, vote["family"]) for v in views.values()),
                    "Unsupported family")


def treatment(plan, height, records):
    """A family can refine a synthetic treatment, never establish a specific construction date or use."""
    accepted = [r for r in records if r["status"] == "candidate"]
    families = {r["family"] for r in accepted}
    original = plan["typology"]
    result = dict(previous=original, proposed=original, action="keep", families=sorted(families))
    if len(families) > 1 or any(r["status"] == "conflict" for r in records):
        return dict(result, action="conflict")
    if not families:
        return result
    family, = families
    # Require a spatially corroborated feature on the same wall from the same pair.
    supported = any(d["kind"] == "window" and set(d["imageIds"]) == set(r["imageIds"])
                    for r in accepted for d in r["details"])
    if not supported:
        return dict(result, action="review")
    style = regional_facades.describe(dict(id="preview", heightM=height))["style"]
    proposed = None
    if family == "ornamented" and height <= 17:
        proposed = "patio-house" if style == "house" else "historic-block"
    elif family == "modern" and style == "block":
        proposed = "coastal-block" if plan["context"] == "coastal" else "apartment-block"
    # Retain municipal ensemble context. A shop, a wide shutter or a partial
    # tower view cannot establish the architectural family of the whole building.
    if not proposed or original == "reus-row":
        return dict(result, action="review")
    return dict(result, proposed=proposed, action="consistent" if proposed == original else "preview")


def decorate(tiles, plans, report):
    records = defaultdict(list)
    heights = defaultdict(float)
    for row in report["walls"].values():
        records[row["buildingId"]].append(row)
    for tile in tiles:
        for wall in tile["walls"]:
            bid = wall["buildingId"]
            heights[bid] = max(heights[bid], wall["sizeM"][1])
    require(records.keys() == heights.keys(), "Missing owner")
    decisions = {bid: treatment(plans[bid], heights[bid], rows) for bid,rows in records.items()}
    adjusted = {bid: dict(plans[bid], typology=decision["proposed"]) for bid,decision in decisions.items()}
    stats = fronts.prepare(tiles, {}, False, adjusted)
    actions = Counter()
    for tile in tiles:
        for wall in tile["walls"]:
            record = report["walls"].get(wall["wallId"])
            if not record:
                continue
            require(record["buildingId"] == wall["buildingId"], "Mismatched building")
            wall["photoReview"] = []
            for detail in record["details"]:
                if record["status"] == "conflict" or decisions[wall["buildingId"]]["action"] == "conflict":
                    review = dict(detail, action="review", reason="family-conflict")
                else:
                    review = geometry.review(wall, detail, record["details"])
                actions[detail["kind"]+"-"+review["action"]] += 1
                wall["photoReview"].append(review)
    return dict(stats=stats, familyReview=decisions, detailActions=actions)


def build(root, folder, architecture, estimates, queue, report, out):
    require(not out.exists(), "Choose a new preview folder")
    index = read(folder/"index.json")
    verify(index, "regional-front-index")
    validate(report, queue, index)
    regional_archive.verify_world(root, index["worldRevision"])
    require(index["recipe"] == fronts.geometry_recipe(), "Stale front geometry")
    context = regional_neighborhoods.checked(architecture, index)
    buildings = regional_facades.owned(read(root/"world.json"), root)
    tile, = fronts.select(folder, index, buildings, [report["tile"]], None, estimates)
    owners = {r["buildingId"] for r in report["walls"].values()}
    tile["walls"] = [w for w in tile["walls"] if w["buildingId"] in owners]
    require(report["walls"].keys() <= {w["wallId"] for w in tile["walls"]}, "Missing surveyed front")
    original = deepcopy(tile)
    fronts.prepare([original], {}, False, context["buildings"])
    review = decorate([tile], context["buildings"], report)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as temp:
        dest = Path(temp)/"preview"
        dest.mkdir()
        before = export_tile(Path(temp), original, original["walls"])
        after = export_tile(dest, tile, tile["walls"])
        require(before["lods"]["far"] == after["lods"]["far"], "Changed distant geometry")
        data = seal(dict(kind="regional-front-preview", schemaVersion=1, crs=GRID["crs"],
                         verticalReference=VERTICAL, axes=["east", "up", "south"], inspectionOnly=True,
                         worldRevision=index["worldRevision"], indexRevision=index["revision"],
                         completionRevision=regional_completion.manifest(estimates, index)["revision"],
                         architectureRevision=context["revision"], photoRevision=report["revision"],
                         tiles=[after], **review))
        (dest/"facades.json").write_bytes(encoded(data))
        dest.rename(out)
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("world", "index", "architecture", "estimates", "queue", "report", "out"):
        parser.add_argument("--"+key, required=True, type=Path)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    result = build(args.world, args.index, args.architecture, args.estimates, read(args.queue),
                   read(args.report), args.out)
    logging.info("Family decisions %s, detail decisions %s",
                 Counter(r["action"] for r in result["familyReview"].values()), result["detailActions"])
