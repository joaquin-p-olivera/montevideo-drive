"""Freeze a stratified architecture sample and audit every indexed opening in its footprint."""
import argparse
from collections import Counter, defaultdict
from copy import deepcopy
import logging
from pathlib import Path
import tempfile

import regional_architecture_accuracy as accuracy
import regional_architecture_geometry as geometry
import regional_architecture_preview as preview
import regional_completion as completion
import regional_facades
import regional_pbr
from regional_campaign import atomic, seal
from regional_facade_ai_fit import check_clearance
from regional_pbr_context import verify
from regional_world import GRID, digest, encoded, read, require

PARTITION = Path(__file__).with_name("reference")/"architecture_campaign_17.json"


def scope(partition):
    """The historic manifest defines geography only. It predates the 300-sector archive."""
    require(partition["revision"] == seal({k:v for k,v in partition.items() if k != "revision"})["revision"],
            "Changed survey partition")
    areas = {}
    for number, group in enumerate(partition["batches"], 1):
        tiles = group["pending"] + group["retained"]
        require(group["batch"] == number and tiles and len(set(tiles)) == len(tiles)
                and not areas.keys() & set(tiles), "Missing or repeated owner sector")
        areas.update(dict.fromkeys(tiles, number))
    require(areas, "Empty campaign")
    return areas


def priority(number, job, candidates):
    walls = job["walls"]
    old = [(wall, cue) for wall in walls for cue in candidates.get(wall["wallId"], [])
           if cue["kind"] == "window"]
    # Prefer potential disjoint pairs. Actual source independence is checked again after recognition.
    return (len(walls), sum(len(w["sources"].keys()-set(c["imageIds"])) >= 2 for w,c in old),
            len(old), sum(len(w["sources"]) == 3 for w in walls), len({w["buildingId"] for w in walls}),
            -job["frames"], -number)


def indexed_openings(row):
    """Compare a candidate-free layout with the same building after supplying the indexed cues."""
    fronts = row["fronts"]
    if not any(f.get("candidates") for f in fronts):
        return
    heights = completion.common_heights(fronts)
    entered = any(c["kind"] == "door" for f in fronts for c in f.get("candidates", []))
    plain_entry = False
    for front in sorted(fronts, key=lambda f: (-completion.width(f), f["wallId"])):
        key = front["wallId"]
        info = regional_facades.describe(dict(id=row["id"], heightM=heights[key]))
        width = completion.width(front)
        candidates = front.get("candidates", [])
        plain = regional_pbr.layout({}, width, info, not plain_entry)
        placed = regional_pbr.layout(dict(openings=candidates), width, info, not entered)
        plain_entry |= any(o["kind"] == "door" for o in plain)
        entered |= any(o["kind"] == "door" for o in placed)
        for kind in sorted({o["kind"] for o in candidates}):
            targets = [o for o in candidates if o["kind"] == kind]
            boxes = [o["rectM"] for o in plain if o["kind"] == kind]
            matches = accuracy.match(boxes, [o["rectM"] for o in targets])
            for i, cue in enumerate(targets):
                match = next((m for m in matches if m["reference"] == i), None)
                yield dict(wallId=key, buildingId=row["id"], cue=cue, retained=cue in placed,
                           proceduralMatch=match, proceduralRectM=boxes[match["prediction"]] if match else None)


def plan(folder, index, queue, partition):
    verify(index, "regional-front-index")
    verify(queue, "architecture-queue")
    areas = scope(partition)
    entries = {t["id"]:t for t in index["tiles"]}
    require(queue["indexRevision"] == index["revision"] and queue["worldRevision"] == index["worldRevision"]
            and queue["observationRevision"] == index["observationRevision"] and areas.keys() <= entries.keys(),
            "Mismatched architecture index or missing sectors")
    scanned = defaultdict(Counter)
    candidates = defaultdict(list)
    indexed = defaultdict(list)
    for tile, batch in areas.items():
        path = folder/(tile+".json")
        require(digest(path.read_bytes()) == entries[tile]["sha256"], "Corrupt front tile")
        data = read(path)
        require(data["id"] == tile, "Wrong owner tile")
        scanned[batch].update(sectors=1)
        for row in data["buildings"]:
            scanned[batch].update(fronts=len(row["fronts"]), measured=sum("appearance" in f for f in row["fronts"]))
            for record in indexed_openings(row):
                candidates[record["wallId"]].append(record["cue"])
                indexed[batch].append(dict(tile=tile, **record))

    jobs = defaultdict(list)
    for number, job in enumerate(queue["jobs"], 1):
        if job["tile"] in areas:
            jobs[areas[job["tile"]]].append((number, job))
    batches = []
    for batch in sorted(scanned):
        require(jobs[batch], f"No eligible job for survey batch {batch}")
        number, job = max(jobs[batch], key=lambda item: priority(*item, candidates))
        scans = scanned[batch]
        scans.update(eligible=sum(len(j["walls"]) for _,j in jobs[batch]), eligibleJobs=len(jobs[batch]),
                     indexed=len(indexed[batch]), retained=sum(r["retained"] for r in indexed[batch]),
                     proceduralMatches=sum(bool(r["proceduralMatch"]) for r in indexed[batch]))
        batches.append(dict(batch=batch, job=number, tile=job["tile"], counts=scans, indexed=indexed[batch],
                            sample=[w["wallId"] for w in job["walls"]]))
    return seal(dict(kind="architecture-audit-plan", schemaVersion=1, crs=GRID["crs"],
                     partitionRevision=partition["revision"], worldRevision=index["worldRevision"],
                     indexRevision=index["revision"], queueRevision=queue["revision"], batches=batches))


def inspect_wall(wall, row, family_conflict=False):
    """Compare in the stored endpoint axis, including reversed walls and protected openings."""
    require(wall["buildingId"] == row["buildingId"], "Wrong reviewed owner")
    checks = []
    edited = set()
    # Recompute decisions from the unadjusted layout. The source boxes stay intact on near-only edits.
    base = deepcopy(wall)
    for opening in base["openings"]:
        if opening.get("nearPlacement") == "ai-candidate":
            for key in ("nearRectM", "nearPlacement", "supportingImages"):
                del opening[key]
    for cue, review in zip(row["details"], wall["photoReview"], strict=True):
        require(all(review[k] == v for k,v in cue.items()), "Different reviewed detail")
        if row["status"] != "conflict" and not family_conflict:
            require(geometry.review(base, cue, row["details"]) == review, "Unreproducible opening decision")
        else:
            require(review["action"] == "review", "Conflicting family changed geometry")
        target = geometry.stored_rect(wall, cue)
        result = dict(kind=cue["kind"], action=review["action"], imageIds=cue["imageIds"],
                      pairIoU=cue["iou"], baselineM=cue["baselineM"], rectM=target)
        if review.get("reason"):
            result["reason"] = review["reason"]
        elif review["action"] == "review":
            result["reason"] = "undersized" if cue["kind"] == "window" else "review-only-kind"
        if cue["kind"] in ("window", "door"):
            options = [(i,o) for i,o in enumerate(wall["openings"]) if o["kind"] == cue["kind"]]
            if review["action"] in ("aligned", "repositioned"):
                placed = [(i,o) for i,o in options if o.get("supportingImages") == cue["imageIds"]
                          and o.get("nearPlacement") == "ai-candidate" and o["status"] == "procedural"
                          and accuracy.error(o["nearRectM"], target)["center"] <= .001]
                require(len(placed) == 1 and placed[0][0] not in edited and check_clearance(wall),
                        "Unverified or conflicting near placement")
                i, opening = placed[0]
                edited.add(i)
                old, new = opening["rectM"], opening["nearRectM"]
                result.update(beforeM=old, afterM=new, change=accuracy.error(new, old),
                              beforeFit=accuracy.error(old, target), afterFit=accuracy.error(new, target))
                require(result["afterFit"]["iou"] >= result["beforeFit"]["iou"], "Regressing fit")
            elif options:
                best = max((o for _,o in options), key=lambda o: accuracy.error(o["rectM"], target)["iou"])
                result["bestPriorIoU"] = accuracy.error(best["rectM"], target)["iou"]
            # Historical candidates may share photos with the new detector. Neither is a survey.
            result["indexedComparisons"] = [
                dict(sharedImages=sorted(set(o["imageIds"]) & set(cue["imageIds"])),
                     disagreement=accuracy.error(target, o["rectM"]))
                for _,o in options if o["status"] == "candidate"]
        checks.append(result)
    require(base["openings"] == wall["openings"] and
            edited == {i for i,o in enumerate(wall["openings"]) if o.get("nearPlacement") == "ai-candidate"},
            "Undocumented opening edit")
    return dict(buildingId=row["buildingId"], status=row["status"], views=len(row["views"]),
                localized=sum(v["localized"] for v in row["views"]), details=checks)


def meshes(folder, tile):
    """Rebuild both files from the reviewed walls, then remove near-only edits and check the far mesh."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        walls = deepcopy(tile["walls"])
        replay = regional_pbr.export_tile(out, tile, walls)
        for level in ("near", "far"):
            entry = replay["lods"][level]
            data = (folder/entry["path"]).read_bytes()
            require(tile["lods"][level] == entry and digest(data) == entry["sha256"], "Mesh replay mismatch")
        if not any(o.get("nearPlacement") == "ai-candidate" for w in walls for o in w["openings"]):
            return dict(lods=tile["lods"], nearTriangleDelta=0)
        for wall in walls:
            for opening in wall["openings"]:
                if opening.get("nearPlacement") == "ai-candidate":
                    for k in ("nearRectM", "nearPlacement", "supportingImages"):
                        del opening[k]
        prior = regional_pbr.export_tile(out, tile, walls)["lods"]
        require(prior["far"] == tile["lods"]["far"], "Near placement leaked into far mesh")
        return dict(lods=tile["lods"], nearTriangleDelta=tile["lods"]["near"]["triangles"]-prior["near"]["triangles"])


def inspect(folder, entry, queue, index):
    report = read(folder/"recognition.json")
    preview.validate(report, queue, index)
    data = read(folder/"preview"/"facades.json")
    verify(data, "regional-front-preview")
    tile, = data["tiles"]
    require(read(folder/"queue.json") == queue and report["batch"] == entry["job"]
            and report["tile"] == tile["id"] == entry["tile"] and data["inspectionOnly"] is True
            and data["photoRevision"] == report["revision"] and data["indexRevision"] == index["revision"]
            and data["worldRevision"] == index["worldRevision"], "Wrong inspection receipt")
    walls = {w["wallId"]:w for w in tile["walls"] if "photoReview" in w}
    require(walls.keys() == set(entry["sample"]) and len(walls) == sum("photoReview" in w for w in tile["walls"]),
            "Missing or duplicate preview wall")
    rows = {}
    for key, row in report["walls"].items():
        conflict = data["familyReview"][row["buildingId"]]["action"] == "conflict"
        rows[key] = inspect_wall(walls[key], row, conflict)
    actions = Counter(d["kind"]+"-"+d["action"] for r in rows.values() for d in r["details"])
    require(dict(actions) == data["detailActions"], "Mismatched action totals")
    counts = Counter(targets=len(rows), buildings=len({r["buildingId"] for r in rows.values()}),
                     comparable=sum(not r["status"].startswith("insufficient-") for r in rows.values()),
                     localized=sum(r["localized"] for r in rows.values()),
                     paired=sum(len(r["details"]) for r in rows.values()),
                     edits=sum("change" in d for r in rows.values() for d in r["details"]))
    source_counts = report["counts"]
    require(not counts.keys() & source_counts.keys() and
            0 <= source_counts.get("usableImages", 0) <= source_counts.get("calibrated", 0) <= source_counts["requested"]
            and source_counts.get("supplementalRequested", 0) == len(report["recovery"]["inventory"]),
            "Inconsistent request counts")
    require(report["recovery"]["budget"] > 0, "Expected complementary search")
    counts.update(source_counts)
    counts.setdefault("usableImages", 0)
    require(sum(counts[k] for k in ("batchViews", "indexedViews", "inventoryViews"))
            == sum(w["views"] for w in rows.values())
            and all(counts[k] == n for k,n in Counter(w["status"] for w in rows.values()).items()),
            "Inconsistent recognition status totals")
    counts["spansWithDetails"] = sum(bool(r["details"]) for r in rows.values())
    return dict(batch=entry["batch"], job=entry["job"], tile=entry["tile"], counts=counts, actions=actions,
                budget=report["recovery"]["budget"], photoRevision=report["revision"], previewRevision=data["revision"],
                completionRevision=data["completionRevision"], architectureRevision=data["architectureRevision"],
                familyActions=Counter(v["action"] for v in data["familyReview"].values()), walls=rows,
                **meshes(folder/"preview", tile)), walls


def collect(folder, campaign, index, queue, survey=None):
    """Require exactly one complete receipt per planned job. Never count a failed job as a zero."""
    verify(campaign, "architecture-audit-plan")
    require(campaign["queueRevision"] == queue["revision"] and campaign["indexRevision"] == index["revision"],
            "Stale audit plan")
    by_job = {}
    for path in folder.iterdir():
        if path.is_dir() and path.name.isdigit():
            job = read(path/"recognition.json")["batch"]
            require(job not in by_job, "Duplicate live job")
            by_job[job] = path
    expected = [b["job"] for b in campaign["batches"]]
    require(len(set(expected)) == len(expected) and by_job.keys() == set(expected), "Incomplete or foreign campaign")
    batches, walls = [], {}
    scanned, totals, actions, families = Counter(), Counter(), Counter(), Counter()
    for entry in campaign["batches"]:
        path = by_job[entry["job"]]
        result, sample = inspect(path, entry, queue, index)
        require(not walls.keys() & sample.keys(), "Repeated sample wall")
        walls.update(sample)
        scanned.update(entry["counts"])
        totals.update(result["counts"])
        actions.update(result["actions"])
        families.update(result["familyActions"])
        batches.append(dict(result, run=int(path.name)))
    for key in ("completionRevision", "architectureRevision", "budget"):
        require(len({b[key] for b in batches}) == 1, "Mixed inspection settings")
    return seal(dict(kind="architecture-audit", schemaVersion=1, crs=GRID["crs"], inspectionOnly=True,
                     planRevision=campaign["revision"], scanned=scanned, totals=totals, actions=actions,
                     familyActions=families, batches=batches, imageControls=accuracy.image_controls(),
                     fieldMeasurements=accuracy.survey_scores(walls, survey, index["revision"])))


def summary(report):
    scanned, live = report["scanned"], report["totals"]
    lines = ["# Geometric inspection", "",
             f"Reviewed {scanned['sectors']} sectors and {scanned['fronts']} indexed spans. "
             f"The layout accepted {scanned['retained']} of {scanned['indexed']} photographic candidates. "
             f"With those cues withheld, the number of matches at IoU ≥ 0.50 was {scanned['proceduralMatches']}.",
             "", f"The targeted sample covers {live['targets']} of {scanned['eligible']} eligible spans. "
             "Counts of usable images are per job. Spans and image requests have different denominators.",
             "", f"Across {live['buildings']} building records, {live['spansWithDetails']} spans had paired details. "
             f"The search requested {live['supplementalRequested']} additional frames. "
             f"Inventory caps were reached {live['saturatedInventories']} times. Coverage may be incomplete.",
             "", "| Batch | Job | Sector | Usable / requested | Comparable / targeted | Paired details | Opening edits |",
             "| ---: | ---: | --- | ---: | ---: | ---: | ---: |"]
    for b in report["batches"]:
        c = b["counts"]
        link = f"https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/{b['run']}"
        lines.append(f"| {b['batch']} | [{b['job']}]({link}) | `{b['tile']}` | "
                     f"{c['usableImages']} / {c['requested']} | {c['comparable']} / {c['targets']} | "
                     f"{c['paired']} | {c['edits']} |")
    lines.extend([f"| Total | | | {live['usableImages']} / {live['requested']} | "
                  f"{live['comparable']} / {live['targets']} | {live['paired']} | {live['edits']} |",
                  "", "## Annotated development images", "",
                  "| Kind | Matches | Predictions | Labels | Median center error in pixels for matches |",
                  "| --- | ---: | ---: | ---: | ---: |"])
    for kind, scores in sorted(report["imageControls"]["scores"].items()):
        center = scores["matchedMedian"]["center"]
        value = "—" if center is None else f"{center:.2f}"
        lines.append(f"| {kind} | {scores['matched']} | {scores['predicted']} | {scores['references']} | {value} |")
    lines.extend(["", "## Paired details by span", "",
                  "The prior overlap uses the best existing same-kind opening on the same span. "
                  "It can reuse evidence from the two photos. A dash means no applicable prior.",
                  "", "| Batch | Span | Detail | Pair IoU | Best prior IoU | Decision |",
                  "| ---: | --- | --- | ---: | ---: | --- |"])
    for batch in report["batches"]:
        for key, wall in sorted(batch["walls"].items()):
            for d in wall["details"]:
                prior = f"{d['bestPriorIoU']:.3f}" if "bestPriorIoU" in d else "—"
                reason = d["action"] + (" · " + d["reason"] if "reason" in d else "")
                lines.append(f"| {batch['batch']} | `{key}` | {d['kind']} | {d['pairIoU']:.3f} | {prior} | {reason} |")
    lines.extend(["", "Pair agreement and fit to the same photos cannot establish real-world accuracy.",
                  "See fieldMeasurements for surveyed windows." if report["fieldMeasurements"] else
                  "No independent field measurements were supplied. Absolute error in metres is unknown.", ""])
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("index", "queue", "out"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--partition", type=Path, default=PARTITION)
    parser.add_argument("--artifacts", type=Path)
    parser.add_argument("--survey", type=Path)
    args = parser.parse_args()
    require(not args.out.exists() and (not args.survey or args.artifacts), "Choose a fresh output and valid inputs")
    index, queue = read(args.index/"index.json"), read(args.queue)
    campaign = plan(args.index, index, queue, read(args.partition))
    report = None
    if args.artifacts:
        report = collect(args.artifacts, campaign, index, queue, read(args.survey) if args.survey else None)
    atomic(args.out/"plan.json", campaign)
    logging.info("Planned %d batches", len(campaign["batches"]))
    if report:
        atomic(args.out/"audit.json", report)
        (args.out/"audit.md").write_text(summary(report), encoding="utf8")
        logging.info("Reviewed %s", report["totals"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
