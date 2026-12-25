"""Collect paired Mapillary evidence for the unmeasured walls in a sealed street plan."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
import logging
import os
from pathlib import Path

from shapely import STRtree, box
from shapely.geometry import shape

import regional_playable_adaptive as adaptive
import regional_playable_recovery as recovery
from regional_campaign import atomic, seal
from regional_pbr import EXCLUDED
from regional_reconstruction_package import verified
from regional_reconstruction_stream import catalog, checked
from regional_revisit_views import measure
from regional_world import digest, encoded, index_of, read, require


def load(path):
    return verified(path, read(path)["revision"])


def targets(plan, report, tiles):
    by_id = {s["id"]: s for s in report["sectors"] if s["targets"]}
    keys = [key for batch in report["batches"] for key in batch]
    require(report["kind"] == "street-visibility" and len(keys) == len(set(keys))
            and set(keys) == by_id.keys() <= tiles.keys(), "Incomplete street batches")
    result, seen = {}, set()
    for key in keys:
        doc = load(plan/"visibility"/(key+".json"))
        rows = {r["wall"]: r["building"] for r in doc["rows"] if r["source"] == "procedural"}
        require(doc["sector"] == key and doc["revisionSource"] == report["integration"]
                and len(rows) == by_id[key]["targets"] and not seen.intersection(rows)
                and set(rows.values()) <= set(tiles[key]["buildingIds"]), "Invalid street targets")
        result[key] = rows
        seen.update(rows)
    require(len(seen) == report["totals"]["targets"], "Wrong target count")
    return result


def groups(batch, tiles):
    """Parallelize disjoint camera neighborhoods. Adjacent sectors share the exclusion ledger."""
    pending = list(batch)
    while pending:
        group, windows = [], []
        for key in pending:
            window = box(*tiles[key]["bounds"]).buffer(100)
            if all(window.disjoint(other) for other in windows):
                windows.append(window)
                group.append(key)
                if len(group) == 3:
                    break
        yield group
        pending = [key for key in pending if key not in group]


def validate(part, job, owners, reserved, history=None, allocation=None):
    require(part["job"] == job and part["targets"] == len(owners), "Foreign survey checkpoint")
    stats = part["stats"]
    budget = allocation[part["sector"]] if "allocation" in job else None
    selected = set(stats["selectedIds"])
    analyzed = set(stats["analyzedIds"])
    require(stats["tile"] == part["sector"] and len(selected) == len(stats["selectedIds"]) == stats["selected"]
            and len(selected) <= (budget or job)["limit"] and not selected.intersection(reserved)
            and len(analyzed) == len(stats["analyzedIds"]) == stats["analyzed"] and analyzed <= selected
            and all(k.isascii() and k.isdigit() for k in selected), "Invalid camera ledger")
    walls = part["walls"]
    require(len({w["wallId"] for w in walls}) == len(walls) == stats["newSegments"], "Repeated measurement")
    for wall in walls:
        sources = {s["imageId"] for s in wall["sources"]}
        require(owners.get(wall["wallId"]) == wall["buildingId"] and 2 <= len(sources) == len(wall["sources"]) == wall["photos"]
                and sources <= analyzed and wall["confidence"] in ("limited", "higher"), "Invalid wall evidence")
    if "policy" in job:
        require(job["policy"] == adaptive.POLICY and job["previous"] == history["revision"],
                "Different adaptive campaign")
        adaptive.validate(stats, owners, history, walls)
    if budget:
        recovery.validate(stats, owners, history, budget)
    reserved.update(selected)


def archive(folder, output):
    """Keep the completed, image-free checkpoint for replay after Actions expires."""
    report = load(folder/"survey.json")
    require(not report["failures"], "Cannot archive an incomplete survey")
    for key in report["sectors"]:
        index_of(key)
    parts = {key: verified(folder/"sectors"/(key+".json"), pin) for key, pin in report["sectors"].items()}
    output.write_bytes(gzip.compress(encoded(dict(report=report, parts=parts)), mtime=0))


def completed_survey(folder, revision, tiles):
    if folder.is_file():
        with gzip.open(folder) as stream:
            bundle = json.load(stream)
        report = bundle["report"]
        require(report == seal({k: v for k, v in report.items() if k != "revision"})
                and bundle["parts"].keys() == report["sectors"].keys(), "Damaged survey archive")
        for key, part in bundle["parts"].items():
            require(part == seal({k: v for k, v in part.items() if k != "revision"})
                    and part["revision"] == report["sectors"][key], "Damaged survey sector")
        report = dict(report, parts=bundle["parts"])
    else:
        report = load(folder/"survey.json")
    adaptive.validate_history(report.get("history"), tiles)
    planned = [k for batch in report["batches"] for k in batch]
    require(report["kind"] == "street-survey" and report["job"]["integration"] == revision
            and not report["failures"] and 2 <= report["job"]["limit"] <= 16
            and len(planned) == len(set(planned)) and set(planned) == report["sectors"].keys() <= tiles.keys(),
            "Incomplete or foreign survey")
    if "allocation" in report["job"]:
        recovery.validate_schedule(report)
    return report


def promote(rows, observations):
    """Only change appearance on the exact procedural owner and an independently confirmed street."""
    index = {r["wall"]: r for r in rows}
    for obs in observations:
        key = obs["wallId"]
        require(key in index, "Unranked survey wall")
        row = index[key]
        require(row["source"] == "procedural" and obs["buildingId"] == row["building"]
                and key == digest(encoded([row["building"], obs["endpoints"]]))[:24]
                and obs["estimatedMaterial"] in ("brick", "concrete", "plaster")
                and len(obs["tintSRGB"]) == 3 and all(0 <= v <= 1 for v in obs["tintSRGB"])
                and obs["confidence"] in ("higher", "limited") and obs["spread"] <= .06
                and len({s["imageId"] for s in obs["sources"]}) == obs["photos"] >= 2, "Bad survey match")
        if obs["frontage"] == "likely-street" and key not in EXCLUDED:
            row.update(source="mapillary", confidence=obs["confidence"], survey=obs)


def apply_sector(folder, report, key, rows, used):
    history = report.get("history", {})
    prior = history.get("walls", {}).get(key, [])
    promote(rows, prior)
    owners = {r["wall"]: r["building"] for r in rows if r["source"] == "procedural"}
    if "policy" in report["job"]:
        for row in rows:
            if row["wall"] in history.get("checks", {}):
                row["corroborated"] = True
    if not owners and not ("policy" in report["job"] and adaptive.pending(history, key)):
        require(key not in report["sectors"], "Unexpected survey sector")
        return
    require(key in report["sectors"], "Missing survey sector")
    part = (report["parts"][key] if "parts" in report else
            verified(folder/"sectors"/(key+".json"), report["sectors"][key]))
    require(part["sector"] == key, "Wrong survey owner")
    validate(part, report["job"], owners, used, history, report.get("allocation"))
    promote(rows, part["walls"])
    if "policy" in report["job"]:
        stats = part["stats"]
        for row in rows:
            if row["wall"] in stats["checks"]:
                row["corroborated"] = True
        return stats


def run(root, revision, plan, out, limit, token, resume=None, recover=None):
    require(token and 2 <= limit <= 16, "Expected camera access and 2-16 images per sector")
    manifest = verified(root/"integration.json", revision)
    report = load(plan/"report.json")
    require(manifest["kind"] == "regional-integration" and report["integration"] == revision,
            "Different street integration")
    world, _, pe = catalog(root, manifest)
    tiles = {t["id"]: dict(t, assets=src["assets"]) for t, src in zip(world["tiles"], pe["tiles"], strict=True)}
    wanted = targets(plan, report, tiles)
    history = report.get("surveyHistory", {})
    adaptive.validate_history(history, tiles)
    batches = list(report["batches"])
    extra = sorted(k for k in history.get("walls", {}) if k not in wanted and adaptive.pending(history, k))
    require(set(extra) <= tiles.keys(), "Unknown follow-up owner")
    batches.extend(extra[i:i+8] for i in range(0, len(extra), 8))
    wanted.update({k: {} for k in extra})
    require(wanted, "No remaining street survey targets")
    buildings = {}
    for key, tile in tiles.items():
        for layer in ("buildings", "streets", "terrain"):
            checked(root, manifest, tile["assets"][layer]["path"])
        for b in read(checked(root, manifest, "simulation/"+key+".json"))["buildings"]:
            require(b["id"] not in buildings, "Duplicate building")
            buildings[b["id"]] = (dict(b, owner=key, parcel=None), shape(b["footprint"]))
    keys = list(buildings)
    tree = STRtree([buildings[k][1] for k in keys])
    job = dict(integration=revision, plan=report["revision"], limit=limit)
    if history:
        job.update(policy=adaptive.POLICY, previous=history["revision"])
    allocation = {}
    if recover:
        prior = completed_survey(recover, revision, tiles)
        allocation = recovery.schedule(recover, prior, wanted, history, limit)
        job.update(allocation=digest(encoded(allocation)))
    reserved, completed, failures = set(history.get("used", [])), {}, {}
    out.mkdir()

    def record(key, part):
        require(part["sector"] == key, "Wrong checkpoint sector")
        validate(part, job, wanted[key], reserved, history, allocation)
        atomic(out/"sectors"/(key+".json"), part)
        completed[key] = part

    if resume and resume.exists():
        if (resume/"survey.json").exists():
            previous = load(resume/"survey.json")
            require(previous["job"] == job, "Different survey job")
        for key in wanted:
            path = resume/"sectors"/(key+".json")
            if path.exists():
                record(key, load(path))

    def visit(key):
        bounds = box(*tiles[key]["bounds"]).buffer(161)
        local = {keys[i]: buildings[keys[i]] for i in tree.query(bounds)}
        try:
            budget = limit
            options = {}
            if allocation:
                budget = allocation[key]["limit"]
                options["follow_up"] = recovery.Recovery(history, key, allocation[key])
            elif history:
                options["follow_up"] = adaptive.FollowUp(history, key)
            stats, walls, _ = measure(root, tiles, local, key, budget, token, [], set(wanted[key]), reserved,
                                      False, **options)
        except (RuntimeError, OSError, ValueError) as error:
            # Never include request URLs or camera credentials in artifacts.
            logging.warning("Survey failed for %s (%s)", key, type(error).__name__)
            return key, type(error).__name__
        return key, seal(dict(job=job, sector=key, targets=len(wanted[key]), stats=stats, walls=walls))

    with ThreadPoolExecutor(max_workers=3) as pool:
        for number, batch in enumerate(batches, 1):
            for group in groups([k for k in batch if k not in completed], tiles):
                results = list(pool.map(visit, group))
                for key, part in results:
                    if isinstance(part, str):
                        failures[key] = part
                    else:
                        record(key, part)
            totals = {field: sum(p["stats"][field] for p in completed.values())
                      for field in ("selected", "analyzed", "newSegments")}
            totals.update(targets=report["totals"]["targets"], sectors=len(completed), failed=len(failures))
            if history and number == len(batches) and not failures:
                records = {k: p["stats"] for k, p in completed.items()}
                review = adaptive.review(records, tiles)
                totals.update(review["totals"])
                if allocation:
                    totals["recovery"] = recovery.summary(records, allocation)
                atomic(out/"complementary.json", seal(dict(job=job, **review)))
            logging.info("Batch %d/%d %s", number, len(batches), totals)
            atomic(out/"survey.json", seal(dict(kind="street-survey", job=job, totals=totals, failures=failures,
                **(dict(allocation=allocation) if allocation else {}),
                batches=batches, history=history, sectors={k: v["revision"] for k, v in completed.items()},
                attribution="Mapillary contributors, CC BY-SA 4.0")))
            require(completed or not failures, "Initial batch failed, check Mapillary access")
    require(not failures, "Incomplete survey, resume from the uploaded checkpoint")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("root", "plan", "out", "resume"):
        parser.add_argument("--"+flag, type=Path, required=flag != "resume")
    parser.add_argument("--recover", type=Path, help="Completed adaptive survey behind the input plan")
    parser.add_argument("--revision", required=True)
    parser.add_argument("--limit", type=int, required=True)
    run(**vars(parser.parse_args()), token=os.environ.get("MAPILLARY_ACCESS_TOKEN"))
