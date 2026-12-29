"""Resolve municipal names or grid bounds into an exact, connected expansion queue."""
from collections import defaultdict
import json
from pathlib import Path
import unicodedata
import zipfile

import regional_campaign_scale as scale
import regional_expansion as expansion
import regional_growth as growth
import regional_survey as survey
import regional_territory as territory
from regional_campaign import seal
from regional_world import digest, encoded, read, require
from world_grid import tile_id


def normalize(name):
    return " ".join("".join(c for c in unicodedata.normalize("NFKD", name.casefold())
                            if not unicodedata.combining(c)).split())


def scope(plan, neighborhood, bounds):
    require(bool(neighborhood) != bool(bounds), "Choose a neighborhood or grid bounds")
    if neighborhood:
        codes = [k for k, area in plan["neighborhoods"].items()
                 if normalize(area["name"]) == normalize(neighborhood)]
        require(len(codes) == 1, "Unknown or ambiguous municipal neighborhood")
        return {t["id"] for t in plan["tiles"] if t["neighborhoodsM2"].get(codes[0], 0) > 0}
    x, y, end_x, end_y = bounds
    require(x < end_x and y < end_y, "Expected nonempty half-open grid bounds")
    return {t["id"] for t in plan["tiles"] if x <= t["index"][0] < end_x and y <= t["index"][1] < end_y}


def windows(plan, targets, block=territory.BLOCK):
    """Limit each WFS query to one non-overlapping grid block."""
    groups = defaultdict(list)
    for t in plan["tiles"]:
        if t["id"] in targets and t["status"] == "survey" and t["edgeSteps"] is not None:
            x, y = t["index"]
            groups[x//block, y//block].append((x, y))
    for _, cells in sorted(groups.items()):
        xs, ys = zip(*cells)
        yield [min(xs), min(ys), max(xs)+1, max(ys)+1]


def owner_priorities(world, rows):
    """Count distinct referenced buildings that eligible owners could supply."""
    wanted = defaultdict(set)
    for tile in world["tiles"]:
        for ref in tile["missingBuildingReferences"]:
            wanted[ref["owner"]].add(ref["id"])
    return {cell: len(wanted[row["id"]]) for cell, row in rows.items() if row["id"] in wanted}


def batches(rows, baseline, count, limit, *, preferred=None, balanced=False, urban=None):
    """Preserve the connected order and never split a reconstruction rectangle."""
    require(2 <= limit <= 12 and 2 <= count <= 256, "Choose 2–256 sectors and a batch size of 2–12")
    require(limit != 2 or count % 2 == 0, "An odd total requires a batch size of at least three")
    groups = []
    # Two six-sector rectangles fill a twelve-sector batch without stranding four slots.
    block = limit//2 if balanced and limit > 8 and count > limit else limit
    for rectangle in growth.choose(rows, baseline, count, max_block=block, preferred=preferred, urban=urban):
        if not groups or sum(map(len, groups[-1])) + len(rectangle) > limit:
            groups.append([])
        groups[-1].append(rectangle)
    return groups


def members(group):
    return sorted(tile_id(*cell) for block in group for cell in block)


def prospects(request, index, data, districts, catalog, saved, *, pinned=None):
    revision = index["worldRevision"]
    initial = territory.build(data, districts, index, revision)
    if request.get("targetTotal"):
        targets = set(request["frontier"])
    else:
        targets = scope(initial, request["neighborhood"], request["bounds"])
    require(targets, "The selected area does not intersect Montevideo")
    block = 6 if request.get("targetTotal") else territory.BLOCK
    surveys = pinned or ([read(path) for path in saved] if saved else
                         [survey.survey(catalog, window) for window in windows(initial, targets, block)])
    require(surveys, "No survey prospects in this area")
    plan = territory.build(data, districts, index, revision, surveys)
    certified = {tuple(t["index"]) for t in plan["tiles"] if t["status"] == "certified"}
    if request.get("urbanOnly"):
        # Restrict the candidate pool for both initial selection and seam repairs.
        urban = scale.urban_areas(request, plan)
        require(urban and all(urban[c] > 0 for c in certified), "Nonurban baseline")
        targets &= {t["id"] for t in plan["tiles"] if urban[tuple(t["index"])] > 0}
    eligible = {t["id"] for t in plan["tiles"] if t["id"] in targets and t["status"] == "candidate"
                and t["edgeSteps"] is not None}
    candidates = growth.candidates(surveys, catalog, certified)
    rows = {cell: row for cell, row in candidates.items() if row["id"] in eligible}
    return plan, surveys, certified, rows


def prepare(request, index, data, districts, catalog, saved, *, world=None, pinned=None):
    require(request["baseline"] == index["worldRevision"], "Wrong initial revision")
    plan, surveys, certified, rows = prospects(request, index, data, districts, catalog, saved, pinned=pinned)
    if world is not None:
        require(world["revision"] == request["baseline"], "Wrong neighbor baseline")
    priorities = owner_priorities(world, rows) if world is not None else {}
    auto = bool(request.get("targetTotal"))
    weights = scale.rank(plan, rows, priorities) if auto else priorities
    urban = scale.urban_areas(request, plan)
    groups = batches(rows, certified, request["count"], request["batchSize"], preferred=weights,
                     balanced=auto, urban=urban)
    extra = dict(priorityScores={rows[c]["id"]: n for c, n in weights.items()}, surveys=surveys) if auto else {}
    selected = [rows[tuple(cell)] for group in groups for block in group for cell in block]
    extra.update(scale.urban_selection(urban, selected, certified))
    expansion.check_catalog(data, catalog, selected)
    return seal(dict(kind="regional-campaign-plan", schemaVersion=1, request=request,
                     territoryRevision=plan["revision"], neighborhoodRevision=districts.revision,
                     boundaryRevision=data["revision"], indexRevision=index["revision"],
                     surveyDigests=[digest(encoded(s)) for s in surveys], eligible=len(rows),
                     groups=groups, selected=selected,
                     neighborDemand={rows[c]["id"]: n for c, n in priorities.items()}, **extra))


CHECKPOINT_411 = "8209e9b1cd59e4fe696767b2ae6fc5dd469a49a3f3eefc826fbbcd14a282748b"
PLAN_500 = "caaf16d59c39610871067aece47314421008d845bf23fdd98c9fcf3a4ab4b0d4"


def planned_500(certificate, request, world, index, data, districts, catalog):
    """Replay the reviewed frontier against current inputs before any reconstruction."""
    require(certificate == CHECKPOINT_411, "Expected the approved 411-sector certificate")
    with zipfile.ZipFile(Path(__file__).parent/"reference/expansion-500.zip") as archive:
        plan = json.loads(archive.read("plan.json"))
    require(plan["revision"] == PLAN_500 and seal({k: v for k, v in plan.items() if k != "revision"}) == plan
            and plan["request"] == request and plan["indexRevision"] == index["revision"]
            and plan["boundaryRevision"] == data["revision"] and plan["neighborhoodRevision"] == districts.revision
            and plan["surveys"], "Stale plan, evidence or budgets. Review a new auto-500 plan.")
    computed = prepare(request, index, data, districts, catalog, None, world=world, pinned=plan["surveys"])
    require(computed == plan, "Expansion selection changed since planning")
    return computed


def next_build(plan, number, world, catalog):
    group = plan["groups"][number]
    wanted = set(members(group))
    rows = [row for row in plan["selected"] if row["id"] in wanted]
    evidence = dict(kind="regional-urban-survey", grid=world["grid"], candidateTiles=len(rows), tiles=rows)
    return growth.generate(world, [evidence], catalog, len(wanted), 1, "lidar2024-wfs-pilot-v1",
                           rectangles=group, boundary=plan.get("boundaryRecords"))["plan"]
