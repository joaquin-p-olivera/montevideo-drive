"""Plan and execute a resumable, single-revision territorial expansion."""
import argparse
from dataclasses import dataclass
import logging
import shutil
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace

import lidar_catalog as lidar
import regional_archive as archive
from regional_campaign import atomic, seal
from regional_campaign_scale import URBAN_FIRST, URBAN_STEP, check_milestone, frontier, progress
from regional_campaign_traversal import Traversal
from regional_campaign_delivery import certify, inventory
from regional_campaign_history import resume
from regional_campaign_plan import members, next_build, prepare
from regional_campaign_repair import assess, replace, replan
import regional_campaign_geometry as geometry
import regional_expansion as expansion
import regional_neighborhood_map as neighborhoods
import regional_territory_sources as sources
from regional_world import digest, encoded, read, require


@dataclass(frozen=True)
class Seed:
    world: Path
    revision: str
    index: Path
    observations: Path
    reuse: Path | None = None
    certificate: str | None = None

    def validate(self):
        archive.verify_world(self.world, self.revision)
        catalog, index = read(self.world/"world.json"), read(self.index)
        expansion.validate_inputs(catalog, index, read(self.observations), self.revision)
        return catalog, index


def check_seal(document, kind):
    require(document["kind"] == kind and document["schemaVersion"] == 1 and document["revision"] ==
            digest(encoded({k: v for k, v in document.items() if k != "revision"})), f"Invalid {kind}")


def verify_history(plan, receipt):
    check_seal(plan, "regional-campaign-plan")
    check_seal(receipt, "regional-campaign-certificate")
    groups, history = plan["groups"], receipt["history"]
    require(receipt["planRevision"] == plan["revision"] and 0 < len(history) <= len(groups)
            and receipt["complete"] == (len(history) == len(groups)), "Mismatched campaign history")
    parent = plan["request"]["baseline"]
    for number, (group, record) in enumerate(zip(groups, history)):
        proof = record["verification"]
        require(record["added"] == members(group) and proof["passed"] is True
                and record["previous"] == proof["previousRevision"] == parent
                and proof["currentRevision"] == record["worldRevision"]
                and proof["newTiles"] == len(record["added"]), "Broken campaign chain")
        if plan["request"].get("targetTotal"):
            require(proof["totalTiles"] == proof["priorTiles"] + len(record["added"]), "Batch size drift")
        if "browserCoverage" in proof:
            coverage = proof["browserCoverage"]
            reused = coverage["reused"]
            require(reused == sorted(set(reused)) and set(reused).isdisjoint(record["added"])
                    and coverage["visited"] >= max(2, len(record["added"]))
                    and coverage["visited"] + len(reused) == proof["totalTiles"]
                    and coverage["source"] == (parent if reused else None)
                    and (not reused or 0 < number < len(groups)-1), "Invalid browser coverage")
        parent = record["worldRevision"]
    require(parent == receipt["worldRevision"], "Uncertified world revision")
    if receipt["complete"] and plan["request"].get("targetTotal"):
        require(history[-1]["verification"]["totalTiles"] == plan["request"]["targetTotal"],
                "Expansion did not reach the requested total")


def restore(bundle, destination, expected):
    plan, receipt = read(bundle/"plan.json"), read(bundle/"certificate.json")
    verify_history(plan, receipt)
    require(receipt["revision"] == expected and inventory(bundle) == receipt["files"],
            "Incorrect or damaged campaign bundle")
    revision = receipt["worldRevision"]
    archive.restore(bundle/"world.zip", destination, revision)
    seed = Seed(destination, revision, bundle/"index/index.json", bundle/"observations.json",
                bundle/"incremental", expected)
    world, index = seed.validate()
    for product in ("territory.json", "preview/facades.json", "incremental/snapshot.json", "camera-queue.json"):
        layer = read(bundle/product)
        require(layer["worldRevision"] == revision and layer["indexRevision"] == index["revision"],
                f"Mixed campaign versions in {product}")
    expected_ids = {sid for entry in receipt["history"] for sid in entry["added"]}
    for name in ("pe", "ge"):
        handoff = read(bundle/(name+".json"))
        require(handoff["worldRevision"] == revision and {t["id"] for t in handoff["tiles"]} == expected_ids,
                "Mismatched handoff")
    require(len(world["tiles"]) == receipt["history"][-1]["verification"]["totalTiles"], "Wrong coverage")
    return seed, plan, receipt


def reconstruct(seed, work, build, roofer, diagnostics):
    atomic(diagnostics/"build.json", build)
    # The enclosing batch owns this cache. Only verified matching packages survive a replan.
    scratchpad = work/"reconstruction"
    scratchpad.mkdir(exist_ok=True)
    try:
        expansion.build(SimpleNamespace(out=scratchpad, world=seed.world, roofer=roofer, workers=2,
                                        recover_sources=True), build)
    finally:
        for name in ("result.json", "cross-batch-audit.json"):
            path = scratchpad/"state"/name
            if path.exists():
                atomic(diagnostics/name, read(path))
        for log in (scratchpad/"state/work").glob("*/*/*.log"):
            if log.is_file() and log.stat().st_size and not (scratchpad/"city").exists():
                # Keep a bounded tail with the failed stage, without packaging LiDAR or mesh caches.
                with log.open("rb") as stream:
                    stream.seek(max(0, log.stat().st_size-12000))
                    atomic(diagnostics/log.relative_to(scratchpad/"state/work").with_suffix(".json"),
                           dict(tail=stream.read().decode("utf8", "replace")))
    (scratchpad/"city").rename(work/"city")
    atomic(work/"state/result.json", read(scratchpad/"state/result.json"))


def execute(seed, plan, history, root, catalog, roofer, token, max_batches, *,
            repair_limit=2, certificate=None, surveys=None, geometry_history=None):
    """Retry only verified boundary conflicts. Never advance a failed checkpoint."""
    root.mkdir(parents=True, exist_ok=True)
    start = len(history)
    require(start < len(plan["groups"]), "Campaign already complete")
    traversal = Traversal() if plan.get("request", {}).get("targetTotal") else None
    latest = None
    repairs = 0
    while len(history) < len(plan["groups"]) and (not max_batches or len(history)-start < max_batches):
        if plan.get("request", {}).get("targetTotal"):
            repairs = 0
        number = len(history)
        label = f"batch-{number+1:03d}"
        destination = root/label
        require(not destination.exists(), "Choose a fresh output or resume a certified batch")
        with tempfile.TemporaryDirectory(dir=root) as scratch:
            work = Path(scratch)
            if latest:
                seed, _, _ = restore(latest, work/"parent", receipt["revision"])
            logging.info("Building %s from %s", label, seed.revision)
            world, index = seed.validate()
            diagnostics = root/"diagnostics"/label
            seen = set()
            automatic = bool(plan.get("request", {}).get("targetTotal"))
            if geometry_history:
                require(automatic and certificate, "Expected a certified target campaign")
                plan, seen = geometry.replay(geometry_history, diagnostics.parent, label, plan,
                                             history, certificate, world, index, sources.load(sources.SOURCE),
                                             neighborhoods.Geography(read(neighborhoods.REFERENCE)), catalog)
                atomic(root/"plan.json", plan)
                geometry_history = None
            while True:
                if automatic:
                    key = geometry.strategy(plan, number, seed.revision)
                    require(key not in seen, "Refusing to repeat a failed geometry strategy")
                    seen.add(key)
                build = next_build(plan, number, world, catalog)
                shared = plan.get("sharedContext")
                if shared and shared["world"] == seed.revision:
                    build = geometry.inject(build, seed.world, world, shared)
                    logging.info("Rebuilding %s with shared geometry %s", label, shared["strategy"])
                try:
                    reconstruct(seed, work, build, roofer, diagnostics)
                    break
                except RuntimeError:
                    # A source outage can interrupt a changed plan. Retry the pending
                    # strategy without labeling its geometry as rejected.
                    if automatic and certificate and len(seen) > 1 and (diagnostics/"result.json").is_file() and \
                            read(diagnostics/"result.json").get("sourceErrors"):
                        atomic(root/"diagnostics/geometry.json",
                               dict(batch=label, certificate=certificate, retryCurrent=True))
                    raise
                except ValueError:
                    proof = "result.json" if plan.get("request", {}).get("targetTotal") else "cross-batch-audit.json"
                    if not (diagnostics/proof).is_file():
                        raise
                    if repairs >= repair_limit:
                        if automatic and certificate:
                            assess(diagnostics, plan, number, seed.revision, world)
                            atomic(root/"diagnostics/geometry.json", dict(batch=label, certificate=certificate))
                        raise
                    data = sources.load(sources.SOURCE)
                    districts = neighborhoods.Geography(read(neighborhoods.REFERENCE))
                    if automatic:
                        revised = geometry.recover(diagnostics, plan, history, certificate, world,
                                                   index, data, districts, catalog, surveys)
                    else:
                        failure = assess(diagnostics, plan, number, seed.revision, world)
                        revised = replace(plan, history, certificate, index, data, districts, catalog, surveys, *failure)
                    repairs += 1
                    attempt = root/"diagnostics"/f"{label}-retry-{len(seen) if automatic else repairs}"
                    diagnostics.rename(attempt)
                    atomic(attempt/"original.json", plan)
                    atomic(attempt/"replacement.json", revised)
                    logging.warning("Replanned %s after verified conflict: %s", label, revised["repairs"][-1])
                    plan = revised
                    atomic(root/"plan.json", plan)
            if (work/"reconstruction").is_dir():
                shutil.rmtree(work/"reconstruction")
            # The first batch populates an empty cache. Always close with a full sweep.
            end = min(len(plan["groups"]), start+max_batches) if max_batches else len(plan["groups"])
            options = {"traversal": traversal} if traversal and end-start > 2 and number+1 < end else {}
            receipt = certify(seed, work, build, plan, history, token, **options)
            verify_history(plan, receipt)
            audit = progress(plan, receipt) if plan.get("request", {}).get("targetTotal") else None
            (work/"delivery").rename(destination)
        history = receipt["history"]
        certificate = receipt["revision"]
        atomic(root/"plan.json", plan)
        atomic(root/"latest.json", dict(directory=label, certificate=receipt["revision"],
                                        worldRevision=receipt["worldRevision"], complete=receipt["complete"]))
        if audit is not None:
            atomic(root/"progress.json", seal(dict(kind="regional-expansion-progress", schemaVersion=1,
                                                   certificate=certificate, **audit)))
        # Only retire this invocation's previous bundle after the successor is durable.
        if latest:
            shutil.rmtree(latest)
        latest = destination
        logging.info("Certified %s. Checkpoint %s", label, receipt["revision"])
    return receipt


def retry_initial(folder, seed, certificate, request, index, world, data, districts, catalog):
    """Continue a failed first batch using only validated diagnostics, never partial models."""
    require(not (folder/"latest.json").exists(), "Resume from the last successful checkpoint instead")
    plan = read(folder/"plan.json")
    check_seal(plan, "regional-campaign-plan")
    # Earlier dispatches wrote the replacement only under the individual attempt.
    attempts = sorted((folder/"diagnostics").glob("batch-001-retry-*/replacement.json"),
                      key=lambda path: int(path.parent.name.split("-")[-1]))
    for path in attempts:
        candidate = read(path)
        check_seal(candidate, "regional-campaign-plan")
        if len(candidate["repairs"]) > len(plan.get("repairs", [])):
            require(candidate["repairs"][-1]["previousPlan"] == plan["revision"], "Broken retry history")
            plan = candidate
    require(plan["request"] == request and plan["indexRevision"] == index["revision"]
            and plan["boundaryRevision"] == data["revision"] and plan["neighborhoodRevision"] == districts.revision,
            "Incompatible failed campaign")
    diagnostics = folder/"diagnostics/batch-001"
    failure = assess(diagnostics, plan, 0, seed.revision, world)
    return replace(plan, [], certificate, index, data, districts, catalog, None, *failure)


def run(args):
    milestone = getattr(args, "urban_milestone", None)
    if milestone is not None:
        require(args.checkpoint and (args.resume or (args.history and args.target_total == milestone)),
                "Continuous expansion requires a checkpoint and verified survey history")
    geometry_history = getattr(args, "geometry_history", None)
    if geometry_history:
        require(args.checkpoint and (args.resume or args.target_total) and not args.retry_initial
                and not args.survey, "Geometry history requires a pinned campaign")
    root = args.out.resolve()
    root.mkdir(parents=True)
    require(0 <= args.photo_limit <= 100 and args.max_batches >= 0, "Invalid campaign budgets")
    token = os.environ.pop("MAPILLARY_ACCESS_TOKEN", None)
    data = sources.load(sources.SOURCE)
    districts = neighborhoods.Geography(read(neighborhoods.REFERENCE))
    catalog = lidar.read_catalog(args.catalog) if args.catalog else lidar.fetch_catalog()
    history = []
    if getattr(args, "planned_500", False):
        require(args.checkpoint and not args.survey and not args.retry_initial, "Expected a new pinned extension")
        args.target_total = 500
    if getattr(args, "deferred", False):
        require(args.checkpoint and not args.survey, "Deferred recovery needs a certified checkpoint")
    if args.retry_initial:
        require(args.checkpoint and args.target_total and not args.survey, "Expected a failed target campaign")
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        if args.history:
            require(args.checkpoint and not args.resume and not args.repair, "History requires a new extension")
        if args.checkpoint:
            seed, prior, receipt = restore(args.checkpoint, Path(tmp)/"parent", args.certificate)
        else:
            require(args.world and args.index and args.observations and args.revision and not args.certificate,
                    "Supply a certified seed or checkpoint")
            seed = Seed(args.world.resolve(), args.revision, args.index, args.observations)
        if args.resume or args.repair:
            require(args.checkpoint and not args.revision and not (args.resume and args.survey),
                    "Resume and repair require a pinned checkpoint")
            plan = prior
            history = receipt["history"]
            require(plan["boundaryRevision"] == data["revision"] and plan["neighborhoodRevision"] == districts.revision,
                    "Territorial sources changed")
            expansion.check_catalog(data, catalog, plan["selected"])
            if args.repair:
                plan = replan(args.repair, prior, receipt, read(seed.world/"world.json"), read(seed.index),
                              data, districts, catalog, args.survey)
                logging.info("Replanned remaining sectors %s", plan["repairs"][-1])
        else:
            if args.checkpoint:
                require(receipt["complete"], "Finish the existing campaign before starting another")
                seed = resume(seed, args.history, args.certificate, Path(tmp))
            world, index = seed.validate()
            request = dict(baseline=seed.revision, neighborhood=args.neighborhood, bounds=args.bounds,
                           count=args.count, batchSize=args.batch_size, photoLimit=args.photo_limit)
            if args.target_total is not None:
                from regional_territory import build as territory
                count = args.target_total - len(world["tiles"])
                if milestone is not None:
                    require(count == URBAN_STEP, "Wrong urban milestone baseline")
                    request["urbanOnly"] = True
                # A reviewed plan or first-batch retry must replay its original policy.
                policy = None if getattr(args, "planned_500", False) else URBAN_FIRST
                if args.retry_initial:
                    original = read(args.retry_initial/"plan.json")
                    check_seal(original, "regional-campaign-plan")
                    policy = original["request"].get("selectionPolicy")
                if policy is not None:
                    require(policy == URBAN_FIRST, "Unknown territorial selection policy")
                    request.update(selectionPolicy=policy)
                targets = frontier(territory(data, districts, index, seed.revision), count,
                                   urban_first=policy == URBAN_FIRST)
                previous = receipt["history"] if args.checkpoint else []
                request.update(targetTotal=args.target_total, count=count, frontier=targets,
                               priorOwners=sorted({sid for b in previous for sid in b["added"]}))
            if getattr(args, "deferred", False):
                from regional_campaign_deferred import recover
                seed, plan = recover(seed, prior, args.certificate, request, data, districts, catalog, Path(tmp))
                args.repair_limit = 0
            elif getattr(args, "planned_500", False):
                from regional_campaign_plan import planned_500
                plan = planned_500(args.certificate, request, world, index, data, districts, catalog)
            elif args.retry_initial:
                plan = retry_initial(args.retry_initial, seed, args.certificate, request, index, world,
                                     data, districts, catalog)
            else:
                pinned = read(geometry_history/"plan.json")["surveys"] if geometry_history else None
                plan = prepare(request, index, data, districts, catalog, args.survey, world=world, pinned=pinned)
        if milestone is not None:
            check_milestone(plan, milestone)
        atomic(root/"plan.json", plan)
        logging.info("Selected %d sectors across %d batches", len(plan["selected"]), len(plan["groups"]))
        if not args.plan_only:
            require(not plan["request"]["photoLimit"] or token, "Missing camera access. Use zero for estimates only.")
            return execute(seed, plan, history, root, catalog, args.roofer, token, args.max_batches,
                           repair_limit=args.repair_limit, certificate=args.certificate, surveys=args.survey,
                           geometry_history=geometry_history)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("world", "index", "observations", "checkpoint", "out", "catalog", "history"):
        parser.add_argument("--"+name, type=Path, required=name == "out")
    parser.add_argument("--certificate")
    parser.add_argument("--urban-milestone", type=int)
    parser.add_argument("--retry-initial", type=Path)
    parser.add_argument("--geometry-history", type=Path)
    parser.add_argument("--revision")
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--deferred", action="store_true")
    target.add_argument("--target-total", type=int)
    target.add_argument("--planned-500", action="store_true")
    target.add_argument("--neighborhood")
    target.add_argument("--bounds", nargs=4, type=int)
    target.add_argument("--resume", action="store_true")
    target.add_argument("--repair", type=Path, help="Failed campaign diagnostics for a verified checkpoint")
    parser.add_argument("--count", type=int, default=4)
    parser.add_argument("--batch-size", type=int, default=12)
    parser.add_argument("--repair-limit", type=int, choices=range(6), default=2)
    parser.add_argument("--max-batches", type=int, default=0)
    parser.add_argument("--photo-limit", type=int, default=4)
    parser.add_argument("--survey", type=Path, action="append")
    parser.add_argument("--roofer", default="roofer")
    parser.add_argument("--plan-only", action="store_true")
    logging.basicConfig(level=logging.INFO)
    run(parser.parse_args())


if __name__ == "__main__":
    main()
