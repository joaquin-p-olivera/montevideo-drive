"""Build revision-bound facade and pedestrian handoffs for a regional expansion."""
from collections import Counter
import logging
import os
from pathlib import Path
import shutil
import subprocess
import sys
from types import SimpleNamespace

import regional_archive as archive
import regional_campaign as photos
from regional_campaign_plan import members
import regional_expansion as expansion
import regional_expansion_check as checks
from regional_campaign_photos import survey_gaps
import regional_front_extension as extension
import regional_fronts as fronts
from regional_incremental import Generation, details
import regional_neighborhood_map as neighborhoods
from regional_road_survey import network as street_crossings
import regional_territory as territory
import regional_territory_sources as sources
from regional_world import read, require, digest, encoded

ROOT = Path(__file__).resolve().parents[1]


def targeted(queue, added):
    """Never spend a new expansion's budget on old gaps."""
    body = {k: v for k, v in queue.items() if k != "revision"}
    body["batches"] = [dict(b, pending=[s for s in b["pending"] if s in added]) for b in queue["batches"]]
    return photos.seal(body)


def wall_layers(previous, city, out, added, cumulative, limit, token, reuse, *, adaptive=False):
    """Migrate frozen observations and bind new measurements before calculating finishes."""
    catalog = read(city/"world.json")
    revision = catalog["revision"]
    tiles = {t["id"]: t for t in catalog["tiles"]}
    work = out.parent
    gen = Generation(out/"incremental", reuse)
    extension.extend(SimpleNamespace(previous=previous.world, previous_revision=previous.revision,
                                     world=city, revision=revision, observations=previous.observations,
                                     cache=work/"front-cache", out=work/"extension", limit=limit or 24,
                                     generation=gen))
    folder = work/"extension"
    observations = read(folder/"observations.json")
    require(sorted(added) == observations["extension"]["newTiles"], "Different expansion owners")
    queue = targeted(read(folder/"campaign.json"), added)
    pending = photos.pending(queue)
    report = {}
    if limit >= 2 and pending:
        observations, report = survey_gaps(city, catalog, folder/"index", observations, set(pending),
                                           limit, len(pending), token, recovery=True, adaptive=adaptive)
        photos.atomic(out/"photo-report.json", report)
        # Read the immutable geometry again, attaching the new evidence before material generation.
        initial = read(folder/"index/index.json")
        gen.finish(catalog, initial)
        replay = Generation(work/"photo-geometry", out/"incremental")
        index, _ = fronts.build(city, revision, work/"front-cache", out/"index", observations, generation=replay)
        require(index["totals"]["fronts"] == initial["totals"]["fronts"]
                and index["totals"]["measuredTints"] >= initial["totals"]["measuredTints"],
                "Camera survey changed the frontage inventory")
    else:
        (folder/"index").rename(out/"index")
        index = read(out/"index/index.json")
    photos.atomic(out/"observations.json", observations)
    expansion.validate_inputs(catalog, index, observations, revision)
    todo = photos.campaign(index, observations, tiles, revision, limit or 24)
    photos.atomic(out/"camera-queue.json", todo)
    preview = details(city, revision, out/"index", out, cumulative, gen)
    gen.finish(catalog, index)
    coverage = Counter()
    owners = set(cumulative)
    for tile in index["tiles"]:
        if tile["id"] in owners:
            coverage.update({key: tile[key] for key in ("fronts", "measuredTints", "missingPhotos")})
    camera = {k: report.get(k, 0) for k in ("allocated", "selected", "analyzed", "newSegments")}
    return dict(campaignCoverage=coverage, requested=len(pending) if limit >= 2 else 0, budgetPerSector=limit,
                remaining=sorted(set(photos.pending(todo)) & set(cumulative)),
                measuredWalls=len(observations["walls"]), preview=preview["stats"],
                **({"camera": camera} if adaptive else {}))


def browser_check(previous, city, plan, preview, traversal=None):
    """Run the same GLB, streaming, Chromium and seam gates as a single expansion."""
    def run(*cmd):
        subprocess.run(cmd, cwd=ROOT, check=True)

    run("node", "pipeline/pbr_tests/validate.cjs", preview)
    subprocess.run(["node", "--test", "web/tools/test-regional-streaming.mjs"], cwd=ROOT, check=True,
                   env=dict(os.environ, REGIONAL_CATALOG=str(city/"world.json")))
    prior, current = read(previous.world/"world.json"), read(city/"world.json")

    def verify(samples):
        return checks.verify(prior, current, plan, read(city.parent/"state/result.json"), samples)

    return sweep(city, prior["revision"], current, traversal, verify)


def sweep(city, previous, current, traversal, verify):
    def run(*cmd):
        subprocess.run(cmd, cwd=ROOT, check=True)

    run("web/node_modules/.bin/esbuild", "web/src/world/regional-lab.mjs", "--bundle", "--format=esm",
        "--target=es2022", f"--outfile={city}/lab.js")
    shutil.copyfile(ROOT/"web/lab/index.html", city/"index.html")
    script = ROOT/"web/tools/smoke-regional-lab.py"
    extra = []
    if traversal:
        executable = os.environ.get("CHROMIUM_PATH")
        if not executable:
            from playwright.sync_api import sync_playwright
            with sync_playwright() as driver:
                executable = driver.chromium.executable_path
        executable = Path(executable)
        runtime = digest(encoded([archive.hash_file(p) for p in (script, city/"lab.js", city/"index.html")]
                                 + [str(executable), executable.stat().st_mtime_ns if executable.exists() else None]))
        keys, retained = traversal.select(previous, current, runtime)
        if retained:
            owners = city.parent/"owners.json"
            photos.atomic(owners, dict(revision=current["revision"], owners=sorted(keys.keys()-retained.keys())))
            extra = ["--owners", owners]
    run(sys.executable, script, "--world", city, "--screenshots", city.parent/"smoke", *extra)
    report = read(city.parent/"smoke/smoke-report.json")

    if traversal:
        return traversal.verify(current, keys, retained, report, verify)
    result = verify(report)
    result["browserCoverage"] = dict(visited=len(current["tiles"]), reused=[], source=None)
    return result


def handoffs(city, out, cumulative):
    world = read(city/"world.json")
    revision = world["revision"]
    index = read(out/"index/index.json")
    preview = read(out/"preview/facades.json")
    require(preview["worldRevision"] == index["worldRevision"] == revision
            and preview["indexRevision"] == index["revision"]
            and {t["id"] for t in preview["tiles"]} == set(cumulative), "Preview revision or scope differs")
    tiles = {t["id"]: t for t in world["tiles"]}
    require("pedestrianNetwork" in world, f"No pedestrian network for {cumulative}")
    network = read(city/world["pedestrianNetwork"]["path"])
    gaps = sorted(set(cumulative).intersection(network["missingSectors"]))
    require(not gaps, f"Missing new pedestrian coverage in {gaps}")
    crossings = street_crossings(city, revision, set(cumulative), {})
    visual, gameplay = [], []
    for sid in cumulative:
        tile = tiles[sid]
        props = read(city/tile["metadata"]["props"]["path"])
        require(props["id"] == sid and props.get("pedestrianNavigation", {}).get("schemaVersion") == 1,
                f"Missing accessibility in {sid}")
        counts = Counter(item["kind"] for item in props["instances"])
        visual.append(dict(id=sid, assets=tile["assets"], propsByKind=counts,
                           dependencies=tile["buildingDependencies"]))
        gameplay.append(dict(id=sid, streets=tile["assets"]["streets"], urban=tile["metadata"]["urban"],
                             props=tile["metadata"]["props"], origin=tile["origin"], crossings=crossings[sid]))
    shared = dict(schemaVersion=1, inspectionOnly=True, worldRevision=revision, grid=world["grid"],
                  archive="world.zip", catalog="world.json")
    photos.atomic(out/"pe.json", photos.seal(dict(shared, kind="regional-visual-handoff", tiles=visual,
                  facades="preview/facades.json", facadeRevision=preview["revision"])))
    photos.atomic(out/"ge.json", photos.seal(dict(shared, kind="regional-gameplay-handoff", tiles=gameplay,
                  pedestrianNetwork=world["pedestrianNetwork"], stats=network["stats"],
                  missingSectors=network["missingSectors"])))
    return network["stats"]


def inventory(root):
    paths = list(root.rglob("*"))
    require(not any(p.is_symlink() for p in paths), "Symlink in campaign bundle")
    return {p.relative_to(root).as_posix(): archive.hash_file(p) for p in sorted(paths)
            if p.is_file() and p != root/"certificate.json"}


def certify(previous, work, build, plan, history, token, *, traversal=None):
    """Publish nothing until all products have survived independent validation."""
    city, out = work/"city", work/"delivery"
    out.mkdir()
    number = len(history)
    added = members(plan["groups"][number])
    cumulative = sorted([sid for batch in history for sid in batch["added"]] + added)
    revision = read(city/"world.json")["revision"]
    logging.info("Building facade details for %d cumulative sectors", len(cumulative))
    wall = wall_layers(previous, city, out, added, cumulative, plan["request"]["photoLimit"], token, previous.reuse,
                       adaptive=bool(plan["request"].get("targetTotal")))
    access = handoffs(city, out, cumulative)
    districts = neighborhoods.Geography(read(neighborhoods.REFERENCE))
    refreshed = territory.build(sources.load(sources.SOURCE), districts, read(out/"index/index.json"), revision)
    photos.atomic(out/"territory.json", refreshed)
    verification = browser_check(previous, city, build, out/"preview", traversal)
    archive.pack(city, out/"world.zip", revision)
    archive.restore(out/"world.zip", work/"restored", revision)
    require((city/"world.json").read_bytes() == (work/"restored/world.json").read_bytes(), "Restore differs")
    record = dict(previous=previous.revision, worldRevision=revision, added=added,
                  territoryRevision=refreshed["revision"], verification=verification, walls=wall, accessibility=access)
    # A resumed campaign may have no integration for the intermediate checkpoint.
    if not history and previous.certificate:
        record["sourceCertificate"] = previous.certificate
    photos.atomic(out/"plan.json", plan)
    receipt = photos.seal(dict(kind="regional-campaign-certificate", schemaVersion=1,
                               worldRevision=revision, planRevision=plan["revision"],
                               history=history+[record], complete=number+1 == len(plan["groups"]),
                               files=inventory(out)))
    photos.atomic(out/"certificate.json", receipt)
    return receipt
