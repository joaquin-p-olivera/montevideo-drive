"""One authoritative staged LAZ per source sheet, shared by isolated CI workers.

Source jobs are the only municipal downloaders. Workers use the exact receipt
and fetch a named artifact only for an unbuilt batch; assembly rechecks all
receipts against the package source byte hashes without fetching raw LAZ.
"""
from pathlib import Path
import shutil
import subprocess
import tempfile

import lidar_catalog as lc
import regional_orchestrator as orch
from regional_world import read, require


def jobs(plan, sheets):
    epochs = sorted({b["params"]["epoch"] for b in plan["batches"] if "seedRevision" not in b["params"]})
    return [{"id": s["id"], "sheet": s, "key": orch.fingerprint({"sheet": s, "epochs": epochs})}
            for s in sheets]


def receipt(plan, layout, job, status, sha, size):
    return {"kind": "regional-source-receipt", "schemaVersion": 1, "planRevision": plan["revision"],
            "scheduleRevision": layout["revision"], "id": job["id"], "key": job["key"],
            "filename": job["sheet"]["filename"], "sha256": sha, "bytes": size, "status": status}


def validate_receipt(plan, layout, job, value):
    require(value == receipt(plan, layout, job, value["status"], value["sha256"], value["bytes"])
            and value["status"] in ("downloaded", "cached") and isinstance(value["sha256"], str)
            and orch.HASH.fullmatch(value["sha256"]) and type(value["bytes"]) is int and value["bytes"] > 0,
            f"Invalid authoritative LAZ receipt for {job['id']}")
    return value


def stage_sheet(plan, layout, sid, cache, out):
    job = next((j for j in layout["sourceJobs"] if j["id"] == sid), None)
    require(job is not None, "Unknown source assignment")
    cache, out = Path(cache).resolve(), Path(out).resolve()
    require(not out.exists(), "Choose a fresh source artifact output")
    source = job["sheet"]
    local = cache/source["filename"]
    marker = cache/".sources"/(sid+".json")
    # Cached data with no recorded digest must not be silently trusted.
    if local.exists() and not marker.exists():
        orch.quarantine(local)
    ready, errors = orch.stage_sources([{"sourcePlan":{"sources":[source]}}], cache)
    require(not errors and set(ready)=={sid}, f"Source staging failed: {errors}")
    info = ready[sid]
    value = receipt(plan, layout, job, info["status"], info["sha256"], info["bytes"])
    out.mkdir(parents=True)
    shutil.copyfile(local, out/source["filename"])
    require(check_bytes(out/source["filename"], value), "Source data changed during copy")
    lc.write_json(out/"receipt.json", value)
    return value


def check_bytes(path, value):
    return (path.is_file() and not path.is_symlink() and path.stat().st_size == value["bytes"]
            and orch.file_hash(path) == value["sha256"] and lc.plausible_laz(path))


def read_receipts(plan, layout, root):
    root = Path(root)
    expected = {"regional-source-receipt-"+j["id"] for j in layout["sourceJobs"]}
    require(root.is_dir() and {p.name for p in root.iterdir()} == expected,
            "Missing or unexpected authoritative LAZ receipts")
    result={}
    for j in layout["sourceJobs"]:
        path=root/("regional-source-receipt-"+j["id"])/"receipt.json"
        require(path.is_file(),"Missing authoritative LAZ receipt file")
        result[j["id"]]=validate_receipt(plan,layout,j,read(path))
    return result


def stage_for_worker(batches, cache, receipts, fetch):
    """Fetch only necessary sheets, never call a municipal server."""
    cache = Path(cache).resolve()
    require(cache != orch.config.LIDAR_DIR.resolve(), "Never stage into the production LiDAR directory")
    ready, errors = {}, {}
    ids = sorted({s["id"] for b in batches for s in b["sourcePlan"]["sources"]})
    with orch.lock(cache):
        for sid in ids:
            try:
                value = receipts[sid]
                local = cache/value["filename"]
                if check_bytes(local,value):
                    status = "shared-cached"
                else:
                    if local.exists(): orch.quarantine(local)
                    with tempfile.TemporaryDirectory(dir=cache,prefix=".source-") as tmp:
                        root = Path(tmp)
                        fetch(sid,root)
                        require(read(root/"receipt.json")==value, "Raw source artifact receipt differs")
                        package = root/value["filename"]
                        require(check_bytes(package,value), "Raw source artifact bytes differ")
                        package.rename(local)
                    status = "shared-artifact"
                ready[sid] = {"status":status,"sha256":value["sha256"],"bytes":value["bytes"]}
            except Exception as e:
                errors[sid]=str(e)
    return ready, errors


def github_fetch(run_id):
    require(isinstance(run_id,str) and run_id.isdigit(), "Invalid source workflow run ID")
    def fetch(sid, root):
        # GH_TOKEN is supplied by CI with actions:read. No shell interpolation.
        subprocess.run(["gh","run","download",run_id,"--name","regional-laz-"+sid,
                        "--dir",str(root)],check=True)
    return fetch
