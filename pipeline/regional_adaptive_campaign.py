"""Track complete batches against the original pass counters, including older queues."""
from collections import Counter

import regional_campaign as campaign
from regional_adaptive_review import sealed
from regional_world import require


def origin(plan):
    return plan.get("cycle", {"batches": plan["batches"], "passes": plan["passes"]})


def split(cycle, passes):
    """A sector may advance exactly once. Partial batches are never published."""
    batches, initial = cycle["batches"], cycle["passes"]
    ids = [sid for group in batches for sid in group]
    require(initial.keys() == passes.keys() and len(ids) == len(set(ids)) and set(ids) <= initial.keys()
            and all(0 < len(group) <= 12 for group in batches), "Invalid campaign membership")
    done, pending = [], []
    advanced = set()
    for number, group in enumerate(batches, 1):
        changes = {passes[sid]-initial[sid] for sid in group}
        require(changes in ({0}, {1}), "Partial or repeated campaign batch")
        if changes == {1}:
            advanced.update(group)
            done.append(number)
        else:
            pending.append(number)
    require(advanced == {sid for sid in passes if initial[sid] != passes[sid]}, "Unexpected sector pass")
    return done, pending


def report(plan, observations, index):
    cycle = origin(plan)
    tiles = {t["tile"]: t for t in observations["tiles"]}
    passes = {s: t.get("adaptivePass", 0) for s, t in tiles.items()}
    done, pending = split(cycle, passes)
    rows = []
    images = set()
    for number in done:
        sectors = cycle["batches"][number-1]
        stats = Counter()
        for sid in sectors:
            tile = tiles[sid]
            images.update(tile["analyzedIds"])
            diagnostics = tile["diagnostics"]
            stats.update(dict(sectors=1, analyzed=tile["analyzed"], new=tile["newSegments"],
                              confirmed=tile["confirmedColors"], truncated=int(tile["truncated"]),
                              noSamples=diagnostics["photos"].get("noTargetSamples", 0),
                              rejected=diagnostics["missing"].get("colorRejected", 0)))
        rows.append({"batch": number, "owners": sectors, "stats": dict(stats)})
    totals = Counter()
    for row in rows:
        totals.update(row["stats"])
    return campaign.seal(dict(schemaVersion=1, plan=plan["revision"], index=index["revision"],
                              observations=observations["revision"], coverage=index["totals"],
                              completed=rows, pending=pending, totals=dict(totals), distinctImages=len(images)))


def verified_progress(folder, current, prior, index):
    old = sealed(folder/"queue.json")
    review = sealed(folder/"details.json")["review"]
    require(old["kind"] == "adaptive-revisit" and old["worldRevision"] == current["worldRevision"]
            and review["index"] == index["revision"] and review["plan"] == old["revision"],
            "Campaign does not match this survey")
    require(current["passes"] == {t["tile"]: t.get("adaptivePass", 0) for t in prior["tiles"]},
            "Stale pass counters")
    cycle = origin(old)
    _, remaining = split(cycle, old["passes"])
    require(old["batches"] == [cycle["batches"][i-1] for i in remaining], "Damaged campaign order")
    progress = report(old, prior, index)
    if "campaign" in review:
        require(sealed(folder/"campaign.json") == progress and review["campaign"] == progress["revision"],
                "Inconsistent campaign report")
    pending = progress["pending"]
    require(set(pending) < set(remaining) and
            sum(len(cycle["batches"][i-1]) for i in set(remaining)-set(pending)) == review["processed"],
            "Invalid campaign progress")
    return old, pending


def resume(folder, current, prior, index):
    old, pending = verified_progress(folder, current, prior, index)
    require(pending, "Campaign complete. Start a fresh queue for revisits")
    cycle = origin(old)
    batches = [cycle["batches"][i-1] for i in pending]
    owners = {r["id"]: r for r in current["owners"]}
    ids = [sid for group in batches for sid in group]
    require(set(ids) <= owners.keys(), "Missing campaign targets")
    data = {k: v for k, v in current.items() if k != "revision"}
    if old.get("recovery"):
        data["recovery"] = True
    return campaign.seal(dict(data, cycle=cycle, batches=batches, batchNumbers=pending,
                              owners=[owners[s] for s in ids], search={s: current["search"][s] for s in ids}))


def markdown(progress):
    coverage = progress["coverage"]
    lines = ["## Campaña de fachadas", "",
             f'{coverage["measuredTints"]} de {coverage["fronts"]} tramos con color en el índice regional.',
             f'{progress["distinctImages"]} fotos distintas en la campaña. '
             f'{len(progress["pending"])} lotes pendientes.', "",
             "| Lote | Sectores | Fotos analizadas | Sin muestras | Altas | Corroborados | Colores rechazados | Sectores truncados |",
             "|---|---|---|---|---|---|---|---|"]
    for row in [*progress["completed"], {"batch": "Total", "stats": progress["totals"]}]:
        values = [row["stats"][k] for k in ("sectors", "analyzed", "noSamples", "new", "confirmed", "rejected", "truncated")]
        lines.append("| " + " | ".join(map(str, [row["batch"], *values])) + " |")
    return "\n".join(lines)+"\n"
