"""Drive one bounded territorial expansion from a certified world and its facade evidence."""
import argparse
from contextlib import contextmanager
import logging
import time
from pathlib import Path
from types import SimpleNamespace

import lidar_catalog as lidar
import regional_archive as archive
from regional_campaign import atomic, campaign as photo_campaign
import regional_front_extension as extension
import regional_growth as growth
from regional_incremental import Generation, details
import regional_neighborhood_map as neighborhoods
import regional_orchestrator as builder
import regional_survey as survey
import regional_territory as territory
import regional_territory_sources as sources
from regional_territory_report import export
from regional_world import encoded, read, require


def validate_inputs(world, index, observations, revision):
    cells = territory.baseline(index, revision)
    require(world["revision"] == revision and len(world["tiles"]) == len(cells)
            and {t["id"] for t in world["tiles"]} == cells.keys(), "World and index coverage differ")
    photo_campaign(index, observations, {t["id"]: t for t in world["tiles"]}, revision, 24)


def check_catalog(data, catalog, selected):
    # A sheet can move without changing its ID or its intersection with a cell.
    # Check the same envelope the planner used to certify full halo coverage.
    needed = {sid for t in selected for sid in t["sourceSheets"]}
    pinned = {s["id"]: s["bounds"] for s in data["sheets"] if s["available"]}
    live = {s["id"]: s["bounds"] for s in catalog["sheets"] if s["url"]}
    require(needed and all(sid in pinned and pinned[sid] == live.get(sid) for sid in needed),
            "Selected LiDAR envelopes differ from the municipal snapshot")


def select(plan, report, targets, world, catalog, count):
    """Narrow a complete, planner-validated survey to reachable, eligible targets only."""
    eligible = {t["id"] for t in plan["tiles"] if t["status"] == "candidate"
                and t["edgeSteps"] is not None and t["id"] in targets}
    rows = [t for t in report["tiles"] if t["id"] in eligible]
    require(len(rows) >= count, f"Only {len(rows)} reachable candidates for {count} requested sectors")
    filtered = dict(report, tiles=rows, candidateTiles=len(rows))
    result = growth.generate(world, [filtered], catalog, count, 1, "lidar2024-wfs-pilot-v1")
    result["selection"].update(territoryRevision=plan["revision"], fullSurveyHash=builder.fingerprint(report))
    return result


def prepare(args, world, index, data, districts):
    out = args.out/"planning"
    out.mkdir(parents=True)
    catalog = lidar.read_catalog(args.catalog) if args.catalog else lidar.fetch_catalog()
    if args.job:
        initial = territory.build(data, districts, index, args.revision)
        require(args.job <= len(initial["surveyJobs"]), "Unknown survey job")
        job = initial["surveyJobs"][args.job-1]
        require(job["edgeSteps"] == 1, "Survey window does not touch the certified world")
        atomic(out/"job.json", dict(job, rank=args.job, territoryRevision=initial["revision"]))
        targets = set(job["targets"])
        report = survey.survey(catalog, job["indices"])
    else:
        report = read(args.survey)
        targets = {t["id"] for t in report["tiles"]}
    (out/"survey.json").write_bytes(encoded(report))
    plan = territory.build(data, districts, index, args.revision, [report])
    (out/"territory.json").write_bytes(encoded(plan))
    result = select(plan, report, targets, world, catalog, args.count)
    check_catalog(data, catalog, result["selection"]["selected"])
    for name, value in result.items():
        (out/(name+".json")).write_bytes(encoded(value))
    return report, result


def build(args, plan):
    state = args.out/"state"
    builder.seed(plan, state, args.world)
    result = builder.execute(plan, state, args.out/"lidar", args.roofer, getattr(args, "workers", 1), 2,
                             args.out/"city", recover_sources=getattr(args, "recover_sources", False))
    if result.get("sourceErrors"):
        # Source outages are not evidence against a sector. Bypass geometry replanning.
        failed = ", ".join(sorted(result["sourceErrors"]))
        raise RuntimeError(f"Municipal LiDAR staging failed for {failed}. See result.json sourceErrors")
    require(result["passed"], result.get("compositionError") or "Regional build failed, see state/result.json")
    return result["worldRevision"]


def enrich(args, revision, added, generation):
    folder = args.out/"extension"
    index = folder/"index"
    city = args.out/"city"
    extension.extend(SimpleNamespace(previous=args.world, previous_revision=args.revision, world=city,
                                     revision=revision, observations=args.observations, cache=args.out/"cache",
                                     out=folder, limit=24, generation=generation))
    report = read(folder/"extension.json")
    require(set(report["source"]["newTiles"]) == set(added), "Unexpected extension coverage")
    return report, details(city, revision, index, args.out, added, generation)


def run(args):
    require(2 <= args.count <= 12 and args.job >= 0, "Choose 2–12 sectors and a nonnegative job")
    args.out = args.out.resolve()
    args.out.mkdir(parents=True)
    journal = dict(baseline=args.revision, count=args.count, job=args.job, planOnly=args.plan_only, steps=[])

    @contextmanager
    def step(name):
        logging.info("Starting %s", name)
        record = dict(name=name, status="running")
        journal["steps"].append(record)
        start = time.monotonic()
        atomic(args.out/"progress.json", journal)
        try:
            yield
        except Exception as error:
            record.update(status="failed", error=str(error))
            raise
        else:
            record.update(status="passed")
        finally:
            record.update(seconds=round(time.monotonic()-start, 2))
            atomic(args.out/"progress.json", journal)

    with step("inputs"):
        archive.verify_world(args.world, args.revision)
        world = read(args.world/"world.json")
        index = read(args.index)
        validate_inputs(world, index, read(args.observations), args.revision)
        data = sources.load(sources.SOURCE)
        districts = neighborhoods.Geography(read(neighborhoods.REFERENCE))
    with step("planning"):
        survey_data, campaign = prepare(args, world, index, data, districts)
        added = sorted(t["id"] for t in campaign["selection"]["selected"])
        logging.info("Selected %s", added)
    if args.plan_only:
        return
    generation = Generation(args.out/"incremental", getattr(args, "reuse", None))
    with step("reconstruction"):
        revision = build(args, campaign["plan"])
    with step("facades"):
        report, preview_data = enrich(args, revision, added, generation)
    with step("coverage"):
        updated = read(args.out/"extension/index/index.json")
        next_plan = territory.build(data, districts, updated, revision, [survey_data])
        expected = {t["id"] for t in world["tiles"]} | set(added)
        require({t["id"] for t in updated["tiles"]} == expected, "Wrong updated index coverage")
        dest = args.out/"territory"
        dest.mkdir()
        export(dest, next_plan)
    generation.finish(read(args.out/"city/world.json"), updated)
    summary = dict(baseline=args.revision, worldRevision=revision, added=added, sectors=len(updated["tiles"]),
                   extension=report, preview=preview_data["stats"], territoryRevision=next_plan["revision"])
    (args.out/"summary.json").write_bytes(encoded(summary))
    logging.info("Expansion summary %s", summary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("world", "index", "observations", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--count", type=int, default=4)
    parser.add_argument("--catalog", type=Path)
    parser.add_argument("--reuse", type=Path, help="Prior verified incremental snapshot")
    parser.add_argument("--roofer", default="roofer")
    parser.add_argument("--plan-only", action="store_true")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--survey", type=Path, default=sources.ROOT/"edge-survey.json")
    group.add_argument("--job", type=int, default=0, help="One-based live survey rank, zero for reviewed evidence")
    logging.basicConfig(level=logging.INFO)
    run(parser.parse_args())
