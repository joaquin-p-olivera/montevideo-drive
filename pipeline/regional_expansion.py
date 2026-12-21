"""Drive one bounded territorial expansion from a certified world and its facade evidence."""
import argparse
import logging
from pathlib import Path
from types import SimpleNamespace

import lidar_catalog as lidar
import regional_archive as archive
import regional_completion as completion
import regional_front_extension as extension
import regional_fronts_preview as preview
import regional_growth as growth
import regional_neighborhood_map as neighborhoods
import regional_neighborhoods as architecture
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
    require(index["observationRevision"] == observations["revision"]
            and observations["worldRevision"] == revision
            and builder.fingerprint({k:v for k,v in observations.items() if k != "revision"}) == observations["revision"],
            "Wrong observation revision")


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
    catalog = lidar.read_catalog(args.catalog) if args.catalog else lidar.fetch_catalog()
    if args.job:
        initial = territory.build(data, districts, index, args.revision)
        require(args.job <= len(initial["surveyJobs"]), "Unknown survey job")
        job = initial["surveyJobs"][args.job-1]
        require(job["edgeSteps"] == 1, "Survey window does not touch the certified world")
        targets = set(job["targets"])
        report = survey.survey(catalog, job["indices"])
    else:
        report = read(args.survey)
        targets = {t["id"] for t in report["tiles"]}
    out = args.out/"planning"
    out.mkdir()
    (out/"survey.json").write_bytes(encoded(report))
    plan = territory.build(data, districts, index, args.revision, [report])
    (out/"territory.json").write_bytes(encoded(plan))
    result = select(plan, report, targets, world, catalog, args.count)
    for name, value in result.items():
        (out/(name+".json")).write_bytes(encoded(value))
    return report, result


def build(args, plan):
    state = args.out/"state"
    builder.seed(plan, state, args.world)
    result = builder.execute(plan, state, args.out/"lidar", args.roofer, 1, 2, args.out/"city")
    require(result["passed"], result.get("compositionError") or "Regional build failed, see state/result.json")
    return result["worldRevision"]


def enrich(args, revision, added):
    folder = args.out/"extension"
    index = folder/"index"
    city = args.out/"city"
    extension.extend(SimpleNamespace(previous=args.world, previous_revision=args.revision, world=city,
                                     revision=revision, observations=args.observations, cache=args.out/"cache",
                                     out=folder, limit=24))
    report = read(folder/"extension.json")
    require(set(report["source"]["newTiles"]) == set(added), "Unexpected extension coverage")
    estimates = args.out/"estimates"
    completion.build(index, estimates)
    styles = args.out/"architecture.json"
    styles.write_bytes(encoded(architecture.build(index)))
    details = preview.preview(city, revision, index, args.out/"preview", requested=added,
                              estimates=estimates, architecture=styles)
    return report, details


def run(args):
    require(2 <= args.count <= 12 and args.job >= 0, "Choose 2–12 sectors and a nonnegative job")
    args.out = args.out.resolve()
    args.out.mkdir(parents=True)
    archive.verify_world(args.world, args.revision)
    world = read(args.world/"world.json")
    index = read(args.index)
    validate_inputs(world, index, read(args.observations), args.revision)
    data = sources.load(sources.SOURCE)
    districts = neighborhoods.Geography(read(neighborhoods.REFERENCE))
    survey_data, campaign = prepare(args, world, index, data, districts)
    added = sorted(t["id"] for t in campaign["selection"]["selected"])
    logging.info("Selected %s", added)
    if args.plan_only:
        return
    revision = build(args, campaign["plan"])
    report, details = enrich(args, revision, added)
    updated = read(args.out/"extension/index/index.json")
    next_plan = territory.build(data, districts, updated, revision, [survey_data])
    dest = args.out/"territory"
    dest.mkdir()
    export(dest, next_plan)
    summary = dict(baseline=args.revision, worldRevision=revision, added=added, sectors=len(updated["tiles"]),
                   extension=report, preview=details["stats"], territoryRevision=next_plan["revision"])
    (args.out/"summary.json").write_bytes(encoded(summary))
    logging.info("Expansion summary %s", summary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("world", "index", "observations", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--count", type=int, default=4)
    parser.add_argument("--catalog", type=Path)
    parser.add_argument("--roofer", default="roofer")
    parser.add_argument("--plan-only", action="store_true")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--survey", type=Path, default=sources.ROOT/"edge-survey.json")
    group.add_argument("--job", type=int, default=0, help="One-based live survey rank, zero for reviewed evidence")
    logging.basicConfig(level=logging.INFO)
    run(parser.parse_args())
