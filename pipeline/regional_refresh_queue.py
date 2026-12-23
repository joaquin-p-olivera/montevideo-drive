"""Durable work and per-sector history for the municipal refresh workflow."""
from fractions import Fraction
import shutil

import regional_archive as archive
import regional_municipal as monitor
from regional_pbr_context import verify
from regional_props import LAYERS as PROP_LAYERS
from regional_world import encoded, read, require

PROP_INPUTS = set(PROP_LAYERS) | {"crossings", "accessibility"}
REBUILD = {"lidar", "parcels", "blocks", "green", "streets", "sidewalks", "rambla_sidewalks",
           *PROP_INPUTS}
KIND = "regional-refresh-backlog"


def prop_only(tiles, selected):
    keys = {key for t in tiles for key in selected.get(t, [])}
    return bool(keys) and keys <= PROP_INPUTS


def bridge(before, after):
    """Recover net spatial changes if a monitor succeeded while refresh was offline.

    Both snapshots already retain first absences. Comparing their inventories
    directly preserves the monitor's two-observation deletion rule.
    """
    changes = []
    for layer, rows in after["layers"].items():
        if layer == "accessibility" and layer not in before["layers"]:
            continue
        old = before["layers"][layer]
        for fid in old.keys() | rows.keys():
            if old.get(fid) != rows.get(fid):
                changes.append(dict(layer=layer, before=old.get(fid), after=rows.get(fid)))
    return monitor.queue(dict(changes=changes, revision=after["revision"]))


def event(state, tile, status, **fields):
    state["history"].setdefault(tile, []).append(dict(
        cycle=state["cycle"], scan=state["scan"], status=status, **fields))


def accumulate(folder, snapshot, queue, baseline, previous, scan):
    require(scan >= 0, "Invalid monitor run number")
    state = dict(baseline=baseline, cycle=0, pending={}, deferred={}, history={}, candidate=None)
    source = "monitor"
    if previous:
        state = read(previous/"backlog.json")
        verify(state, KIND)
        for name in ("kind", "schemaVersion", "revision", "crs"):
            state.pop(name)
        prior = read(previous/"snapshot.json")
        monitor.check_previous(prior, snapshot["tiles"], snapshot["lidarMode"])
        require(state["snapshot"] == prior["revision"], "Checkpoint snapshot mismatch")
        require(scan >= state["scan"] and (not scan or scan != state["scan"]
                or state["snapshot"] == snapshot["revision"]), "Stale or conflicting monitor run")
        candidate = state["candidate"]
        if baseline != state["baseline"]:
            require(candidate and baseline == candidate["revision"], "Unrelated certified baseline")
            state.update(candidate=None, baseline=baseline)
        elif candidate:
            require(archive.hash_file(previous/"candidate.zip") == candidate["sha256"],
                    "Damaged candidate checkpoint")
        changes = read(folder/"changes.json")
        if state["snapshot"] == snapshot["revision"]:
            source, queue = "retry", {"batches": []}
        elif changes["previous"] != state["snapshot"]:
            require(not changes["baseline"], "Monitor reset requires a reviewed new series")
            source, queue = "recovered", bridge(prior, snapshot)

    state.update(cycle=state["cycle"]+1, scan=scan, snapshot=snapshot["revision"], source=source)
    # Promote junction work deferred by older versions exactly once.
    for tile, layers in list(state["deferred"].items()):
        if "crossings" not in layers:
            continue
        layers.remove("crossings")
        if not layers:
            del state["deferred"][tile]
        work = state["pending"].setdefault(tile, dict(
            first=state["cycle"], lastAttempt=0, attempts=0, direct=[], context=[]))
        if "crossings" not in work["direct"] + work["context"]:
            work["context"] = sorted(work["context"] + ["crossings"])
            event(state, tile, "observed", direct=[], context=["crossings"])
    for batch in queue["batches"]:
        for item in batch:
            tile = item["id"]
            direct, context = set(item["direct"]), set(item["context"])
            require(tile in snapshot["tiles"], "Change outside monitored coverage")
            held = (direct | context) - REBUILD
            if held:
                state["deferred"][tile] = sorted(held.union(state["deferred"].get(tile, [])))
            if (direct | context) & REBUILD:
                work = state["pending"].setdefault(tile, dict(
                    first=state["cycle"], lastAttempt=0, attempts=0, direct=[], context=[]))
                work["direct"] = sorted(set(work["direct"]) | (direct & REBUILD))
                work["context"] = sorted((set(work["context"]) | (context & REBUILD)) - set(work["direct"]))
            event(state, tile, "observed", direct=item["direct"], context=item["context"])
    return state


def selected(state):
    return {tile: sorted(row["direct"] + row["context"]) for tile, row in state["pending"].items()}


def schedule(world, snapshot, state, limit):
    """Keep packages atomic. Older unserved work wins, then direct impact per unit of cost."""
    require(limit > 0, "Use a positive sector budget")
    scope = set(snapshot["tiles"])
    blocked, owners = set(), set()
    for layer, missing in snapshot["pending"].items():
        if layer in REBUILD:
            for fid in missing:
                row = snapshot["layers"][layer][fid]
                blocked.update(row["direct"] + row["context"])
    pending = state["pending"]
    layers = selected(state)
    jobs = {}
    for region in world["regions"]:
        tiles = set(region["tileIds"])
        require(tiles.isdisjoint(owners), "Overlapping source packages")
        owners.update(tiles)
        hits = sorted(tiles.intersection(pending))
        if not hits:
            continue
        require(tiles <= scope, "Incomplete package monitoring")
        rows = [pending[t] for t in hits]
        # Relative weights are scheduling heuristics, not predicted CPU seconds.
        cost = len(tiles) * (1 if prop_only(tiles, layers) else 2)
        impact = sum(2*len(r["direct"]) + len(r["context"]) for r in rows)
        jobs[region["id"]] = dict(tiles=sorted(tiles), affected=hits, impact=impact, cost=cost,
                                   waitingSince=min(r["lastAttempt"]+1 if r["lastAttempt"] else r["first"] for r in rows),
                                   blockedBy=sorted(tiles & blocked))
    require(scope <= owners and pending.keys() <= scope, "Monitor and certified world coverage differ")

    def priority(name):
        job = jobs[name]
        return job["waitingSince"], -Fraction(job["impact"], job["cost"]), name

    targets = {}
    for rank, name in enumerate(sorted(jobs, key=priority), 1):
        job = jobs[name]
        job["rank"] = rank
        if job["blockedBy"]:
            job["status"] = "unconfirmed"
        elif len(job["tiles"]) > limit:
            job["status"] = "budget"
        else:
            job["status"] = "scheduled"
            targets[name] = job["tiles"]
            limit -= len(job["tiles"])
    return targets, jobs


def finish(state, jobs, candidate):
    if candidate:
        state["candidate"] = candidate
    for name, job in jobs.items():
        status = job["status"]
        require(status in ("validated", "failed", "budget", "unconfirmed"), "Unfinished package")
        for tile in job["tiles"]:
            detail = {k: job[k] for k in ("phase", "error", "blockedBy") if job.get(k)}
            if status == "validated":
                require(candidate, "Cannot clear work without an archive")
                detail.update(revision=candidate["revision"], changes=job["updates"][tile])
            if tile in state["pending"]:
                work = state["pending"][tile]
                if status in ("failed", "validated"):
                    work.update(lastAttempt=state["cycle"], attempts=work["attempts"]+1)
                if status == "validated":
                    del state["pending"][tile]
                event(state, tile, status, package=name, attempts=work["attempts"], **detail)
            elif status == "validated":
                event(state, tile, status, package=name, companion=True, **detail)


def save(out, state, snapshot, previous):
    if state["candidate"]:
        target = out/"candidate.zip"
        if not target.exists():
            shutil.copyfile(previous/"candidate.zip", target)
        require(archive.hash_file(target) == state["candidate"]["sha256"], "Candidate checksum mismatch")
    (out/"snapshot.json").write_bytes(encoded(snapshot))
    # Commit marker last. An interrupted directory cannot be consumed as a checkpoint.
    tmp = out/"backlog.tmp"
    tmp.write_bytes(encoded(monitor.seal(KIND, **state)))
    tmp.rename(out/"backlog.json")
