"""Distribute independent regional packages, then certify one complete world.

Workers have isolated workspaces and caches. They never compose or deploy.
The assembler trusts neither a successful job nor an artifact name: it checks
the plan, exact package hashes, source fingerprints and coverage again.
"""
import argparse
from datetime import datetime
import json
from pathlib import Path
import shutil
import tempfile
import time

import regional_orchestrator as orch
from regional_world import read, require
from lidar_catalog import write_json


def sources(batches):
    found = {}
    for b in batches:
        for s in b["sourcePlan"]["sources"]:
            require(s["id"] not in found or found[s["id"]] == s, "Inconsistent sheet descriptor")
            found[s["id"]] = s
    return [found[k] for k in sorted(found)]


def schedule(plan, runners):
    orch.validate_plan(plan)
    require(type(runners) is int and 1 <= runners <= 8, "Choose 1–8 runners")
    require(plan.get("requireFrozenSeed") and not plan["blockedSingletons"],
            "Distributed expansions need a fully pinned baseline and no blocked cells")
    pending = [b for b in plan["batches"] if "seedRevision" not in b["params"]]
    require(pending and not any(b["blocked"] or "recovery" in b["params"] for b in pending),
            "No buildable fresh batches; recovery pins must be imported as a frozen baseline")
    n = min(runners, len(pending))
    groups = [[] for _ in range(n)]
    loads = [0] * n
    # Balance sector counts first; break ties by existing source affinity.
    # A group shares a local LAZ cache. Separate runners do not share disk.
    for b in sorted(pending, key=lambda b: (-len(b["indices"]), b["indices"], b["id"])):
        bs = {s["id"] for s in b["sourcePlan"]["sources"]}
        def score(i):
            common = len(bs & {s["id"] for s in sources(groups[i])})
            return (loads[i], -common, i)
        i = min(range(n), key=score)
        groups[i].append(b)
        loads[i] += len(b["indices"])
    shards = []
    for i, group in enumerate(groups):
        sheets = sources(group)
        shards.append({"id": f"shard-{i:02d}", "batches": [b["id"] for b in group],
                       "tiles": loads[i], "sources": sheets,
                       "sourceKey": orch.fingerprint(sheets),
                       "packageKey": orch.fingerprint([(b["id"], b["fingerprint"]) for b in group])})
    result = {"kind": "regional-distributed-schedule", "schemaVersion": 1,
              "planRevision": plan["revision"], "requestedRunners": runners,
              "shards": shards, "uniqueSourceSheets": len(sources(pending)),
              "runnerSourceAssignments": sum(len(s["sources"]) for s in shards)}
    result["revision"] = orch.fingerprint(result)
    return result


def validate_schedule(plan, value):
    require(value == schedule(plan, value["requestedRunners"]), "Schedule differs from deterministic plan")
    return value


def selected_batches(plan, layout, shard_id):
    validate_schedule(plan, layout)
    shard = next((s for s in layout["shards"] if s["id"] == shard_id), None)
    require(shard is not None, "Unknown shard")
    by_id = {b["id"]: b for b in plan["batches"]}
    return shard, [by_id[k] for k in shard["batches"]]


def package_info(root, batch):
    """Every freshly generated package must have its exact LAZ hash inventory."""
    receipt = read(root / "receipt.json")
    require(receipt["origin"] == "built" and receipt["fingerprint"] == batch["fingerprint"],
            f"Unexpected worker receipt for {batch['id']}")
    hashes = receipt["sourceHashes"]
    require(set(hashes) == {s["id"] for s in batch["sourcePlan"]["sources"]}
            and all(isinstance(v, str) and orch.HASH.fullmatch(v) for v in hashes.values()),
            "Missing/invalid worker LAZ hashes")
    c = orch.validate_package(root, batch, receipt["revision"])
    return c, hashes


def copy_package(src, dst, batch, expected_revision):
    require(not dst.exists(), "Package destination already exists")
    dst.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dst.parent, prefix=".worker-") as tmp:
        p = Path(tmp) / "package"
        shutil.copytree(src, p)
        c, _ = package_info(p, batch)
        require(c["revision"] == expected_revision, "Package changed during transport")
        p.rename(dst)


def import_prior_package(prior, dst, batch):
    """Reuse a matching package from an earlier attempt even after repartition.

    A schedule change is not a recipe change. Only an exact batch fingerprint,
    verified receipt and matching result row can be imported from a prior run.
    """
    if prior is None or not Path(prior).is_dir():
        return
    matches=[]
    for root in sorted(Path(prior).glob("regional-worker-shard-*")):
        src=root/"packages"/batch["id"]/batch["fingerprint"]
        if not src.is_dir(): continue
        result=read(root/"result.json")
        require(result["kind"]=="regional-worker-result" and result["schemaVersion"]==1
                and root.name=="regional-worker-"+result["shard"],"Invalid prior worker artifact")
        rows=[r for r in result["batches"] if r["id"]==batch["id"]]
        require(len(rows)==1 and rows[0]["state"] in ("built","reused")
                and rows[0]["fingerprint"]==batch["fingerprint"],"Invalid prior package result")
        c,h=package_info(src,batch)
        require(rows[0]["quality"]==orch.summary(src,c) and rows[0]["sourceHashes"]==h,
                "Prior package differs from worker result")
        matches.append((src,c["revision"],h))
    if matches:
        src,rev,h=matches[0]
        require(all((r,digests)==(rev,h) for _,r,digests in matches),"Conflicting prior packages")
        copy_package(src,dst,batch,rev)


def run_worker(plan, layout, shard_id, state, cache, roofer, out, prior=None):
    shard, batches = selected_batches(plan, layout, shard_id)
    state, cache, out = (Path(p).resolve() for p in (state, cache, out))
    require(not out.exists(), "Choose a fresh shard output")
    out.mkdir(parents=True)
    started = orch.now()
    t = time.monotonic()
    statuses, pending = {}, []
    ready, errors = {}, {}
    with orch.lock(state):
        for b in batches:
            path = orch.package_path(state, b)
            try:
                if path.exists():
                    c, hashes = package_info(path, b)
                    statuses[b["id"]] = {"id": b["id"], "state": "reused", "origin": "built",
                        "fingerprint": b["fingerprint"], "quality": orch.summary(path, c), "sourceHashes": hashes}
                    continue
            except (OSError, ValueError, KeyError, TypeError) as e:
                print(f"{b['id']}: quarantine invalid cache: {e}", flush=True)
                orch.quarantine(path)
            if prior:
                import_prior_package(prior,path,b)
                if path.exists():
                    c, hashes = package_info(path,b)
                    statuses[b["id"]] = {"id":b["id"],"state":"reused","origin":"built",
                        "fingerprint":b["fingerprint"],"quality":orch.summary(path,c),"sourceHashes":hashes,
                        "recovery":"prior-worker-artifact"}
                    continue
            pending.append(b)
        if pending:
            ready, errors = orch.stage_sources(pending, cache)
        for b in pending:
            ids = {s["id"] for s in b["sourcePlan"]["sources"]}
            if ids & errors.keys():
                statuses[b["id"]] = {"id": b["id"], "state": "failed", "fingerprint": b["fingerprint"],
                    "error": "Source staging failed", "sourceErrors": {k: errors[k] for k in ids & errors.keys()}}
                continue
            hashes = {k: ready[k]["sha256"] for k in ids}
            try:
                status = orch.build_batch(b, state, cache, hashes, roofer, 1)
                if status["state"] == "built":
                    c, verified = package_info(orch.package_path(state,b), b)
                    require(verified == hashes, "Worker receipt differs from staged LAZ")
                    status.update(origin="built", sourceHashes=verified)
                statuses[b["id"]] = status
            except Exception as e:
                statuses[b["id"]] = {"id": b["id"], "state": "failed", "fingerprint": b["fingerprint"],
                                     "error": str(e)}
        for b in batches:
            status = statuses[b["id"]]
            if status["state"] in ("built", "reused"):
                copy_package(orch.package_path(state,b), out/"packages"/b["id"]/b["fingerprint"],
                             b, status["quality"]["revision"])
    result = {"kind": "regional-worker-result", "schemaVersion": 1, "planRevision": plan["revision"],
              "scheduleRevision": layout["revision"], "shard": shard_id,
              "started": started, "finished": orch.now(), "seconds": round(time.monotonic()-t, 3),
              "sources": ready, "sourceErrors": errors,
              "batches": [statuses[b["id"]] for b in batches],
              "passed": all(v["state"] in ("built", "reused") for v in statuses.values())}
    write_json(out/"result.json", result)
    return result


def validate_workers(plan, layout, artifacts):
    """Check all assigned packages before composition. No local rebuild fallback."""
    validate_schedule(plan, layout)
    artifacts = Path(artifacts)
    expected = {"regional-worker-"+s["id"] for s in layout["shards"]}
    require(artifacts.is_dir() and {p.name for p in artifacts.iterdir()} == expected,
            "Missing or unexpected worker artifact")
    byid = {b["id"]: b for b in plan["batches"]}
    status, packages, hashes, metrics = {}, {}, {}, []
    for shard in layout["shards"]:
        root = artifacts / ("regional-worker-"+shard["id"])
        result = read(root/"result.json")
        require(result.get("kind") == "regional-worker-result" and result["schemaVersion"] == 1
                and result["shard"] == shard["id"] and result["planRevision"] == plan["revision"]
                and result["scheduleRevision"] == layout["revision"] and result["passed"] is True
                and not result["sourceErrors"], f"Incomplete, stale or failed shard {shard['id']}")
        rows = result["batches"]
        require([row["id"] for row in rows] == shard["batches"], "Worker batch assignment differs")
        require({p.name for p in (root/"packages").iterdir()} == set(shard["batches"]),
                "Unexpected worker package inventory")
        for row in rows:
            name = row["id"]
            b = byid[name]
            require(name not in packages and row["state"] in ("built", "reused")
                    and row["fingerprint"] == b["fingerprint"], "Duplicate, failed or wrong-fingerprint batch")
            parent = root/"packages"/name
            require({p.name for p in parent.iterdir()} == {b["fingerprint"]}, "Unexpected package revision directory")
            p = parent/b["fingerprint"]
            c, h = package_info(p, b)
            require(row["quality"] == orch.summary(p,c) and row["sourceHashes"] == h,
                    "Worker result differs from verified package")
            for sid, value in h.items():
                require(sid not in hashes or hashes[sid] == value,
                        f"Different LAZ content for shared source {sid}")
                hashes[sid] = value
            status[name], packages[name] = row, p
        started = datetime.fromisoformat(result["started"])
        finished = datetime.fromisoformat(result["finished"])
        require(started.tzinfo is not None and finished.tzinfo is not None and finished >= started
                and result["seconds"] >= 0, "Invalid worker timing")
        metrics.append({"id": shard["id"], "started": result["started"], "finished": result["finished"],
                        "seconds": result["seconds"], "built": sum(row["state"]=="built" for row in rows),
                        "reused": sum(row["state"]=="reused" for row in rows),
                        "tiles": shard["tiles"], "sourceAssignments": len(shard["sources"]),
                        "municipalDownloads": sum(v.get("status")=="downloaded" for v in result["sources"].values())})
    return status, packages, hashes, metrics


def timing(metrics):
    # Wall clock overlap of complete worker phases, not a measured serial benchmark.
    active = peak = 0
    built = [m for m in metrics if m["built"]]
    events = [(datetime.fromisoformat(m[k]), event) for m in built
              for k,event in (("started",1),("finished",-1))]
    for _,change in sorted(events):
        active += change
        peak = max(peak, active)
    if built:
        elapsed = (max(datetime.fromisoformat(m["finished"]) for m in built)
                   - min(datetime.fromisoformat(m["started"]) for m in built)).total_seconds()
    else:
        elapsed = 0.
    return {"workers": metrics, "peakOverlappingBuildWorkers": peak,
            "workerBuildWindowSeconds": round(elapsed,3),
            "sumBuildWorkerSeconds": round(sum(m["seconds"] for m in built),3)}


def assemble(plan, layout, artifacts, baseline, state, out):
    state, out = Path(state).resolve(), Path(out).resolve()
    require(not out.exists(), "Choose a fresh combined output")
    start = time.monotonic()
    status, packages, hashes, metrics = validate_workers(plan, layout, artifacts)
    orch.seed(plan, state, Path(baseline))
    with orch.lock(state):
        for b in plan["batches"]:
            name = b["id"]
            dst = orch.package_path(state,b)
            if name in packages:
                if dst.exists():
                    c, h = package_info(dst,b)
                    require(c["revision"] == status[name]["quality"]["revision"] and h == status[name]["sourceHashes"],
                            "Conflicting local package during assembly")
                else:
                    copy_package(packages[name], dst, b, status[name]["quality"]["revision"])
            else:
                c = orch.cached_package(state,b)
                require(c and c["revision"] == b["params"]["seedRevision"], "Missing exact frozen package")
                status[name] = {"id":name, "state":"reused","origin":"frozen-seed",
                                "fingerprint":b["fingerprint"],"quality":orch.summary(dst,c)}
        city = orch.compose([(b["id"],orch.package_path(state,b)) for b in plan["batches"]], out,
                            state/"cross-batch-audit.json")
    result = {"kind":"regional-build-result", "planRevision":plan["revision"], "finished":orch.now(),
              "sources":{}, "sourceErrors":{}, "blockedSingletons":[],
              "batches":[status[b["id"]] for b in plan["batches"]], "passed":True,
              "worldRevision":city["revision"], "worldTiles":len(city["tiles"]),
              "buildings":sum(t["coverage"]["buildings"] for t in city["tiles"]),
              "props":sum(t["coverage"]["props"] for t in city["tiles"]),
              "distributed":{"scheduleRevision":layout["revision"], "uniqueSourceSheets":len(hashes),
                             "runnerSourceAssignments":layout["runnerSourceAssignments"],
                             "compositionSeconds":round(time.monotonic()-start,3), **timing(metrics)}}
    write_json(state/"result.json", result)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command",required=True)
    p = sub.add_parser("schedule")
    p.add_argument("--plan",type=Path,required=True)
    p.add_argument("--runners",type=int,default=4)
    p.add_argument("--out",type=Path,required=True)
    for command in ("worker","assemble"):
        p = sub.add_parser(command)
        p.add_argument("--plan",type=Path,required=True)
        p.add_argument("--schedule",type=Path,required=True)
        p.add_argument("--state",type=Path,required=True)
        p.add_argument("--out",type=Path,required=True)
        if command == "worker":
            p.add_argument("--shard",required=True)
            p.add_argument("--cache-dir",type=Path,required=True)
            p.add_argument("--roofer",required=True)
            p.add_argument("--prior-artifacts",type=Path)
        else:
            p.add_argument("--artifacts",type=Path,required=True)
            p.add_argument("--baseline",type=Path,required=True)
    a = parser.parse_args()
    plan = read(a.plan)
    if a.command == "schedule":
        layout = schedule(plan,a.runners)
        write_json(a.out,layout)
        print(json.dumps({"include":[{k:s[k] for k in ("id","sourceKey","packageKey")} for s in layout["shards"]]}))
        return
    layout = read(a.schedule)
    if a.command == "worker":
        result = run_worker(plan,layout,a.shard,a.state,a.cache_dir,a.roofer,a.out,a.prior_artifacts)
    else:
        try:
            result = assemble(plan,layout,a.artifacts,a.baseline,a.state,a.out)
        except Exception as e:
            write_json(a.state/"result.json",{"passed":False,"planRevision":plan["revision"],
                    "scheduleRevision":layout["revision"],"error":str(e)})
            raise
    print(json.dumps(result,indent=2))
    if not result["passed"]:
        raise SystemExit("Worker failed; inspect its partial artifact and logs")


if __name__ == "__main__":
    main()
