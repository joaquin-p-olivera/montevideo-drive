"""Receipt-bound staging and terrain input snapshots for regional_batch.

First acquisition in an empty cache records an observation, not a municipal
signature. Preserve receiptsSHA256 outside the cache in a trusted output.
Use that pin on every reuse and on cold recovery of an approved snapshot.
A changed source needs a reviewed new epoch in a fresh cache. Never repair
or replace an inconsistent cache in place. If killed during publication,
discard the incomplete run and use a fresh cache and output. Local rollback
does not make an external pin durable or authenticate the first observation.

PE integration: pass --admitted-plan-sha256 to regional_batch.py download
and regional_area.py from the authorized admission step's planSHA256 for
this region (canonical encoded region-plan.json). Authenticate that receipt
against its immutable output first. Pass --receipts-sha256 independently
to regional_area.py and on reuse to download. Never derive either expected
value from mutable staged files. Require both matching hashes in report.json
in addition to all existing gates. Unnamed legacy jobs cannot attest admission.

Snapshot space is checked on the output filesystem before copying. Budget
terrain/cloud products separately. A concurrent allocation may still fail.
TemporaryDirectory cleans only job scratch on normal exit or exception.
SIGKILL can strand scratch, so isolate each run and discard its scratch only.
"""

import json
import os
import shutil
import stat
from contextlib import ExitStack
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import build_opener

import laspy
import lidar_catalog as lc
import regional_source_pool as pool
from regional_area import CHUNK_POINTS, check_plan, horizontal_crs
from regional_catalog_preflight import SOURCE, validate_sheet_url
from regional_municipal_sources import NoRedirect
from regional_orchestrator import HASH, file_hash, fingerprint, lock
from regional_world import read, require


def _open(url, timeout):
    response = build_opener(NoRedirect()).open(url, timeout=timeout)
    if (
        response.status != 200
        or response.geturl() != url
        or not response.headers.get("Content-Length")
    ):
        response.close()
        raise ValueError("Expected a complete municipal LAZ response")
    return response


def _validate_stream(path, *, cached):
    with laspy.open(path) as reader:
        header = reader.header
        require(
            header.are_points_compressed and header.point_count > 0,
            "Empty or uncompressed LAZ",
        )
        horizontal_crs(header, False)
        if cached:
            # The external digest covers all bytes. Also reject a header-only
            # receipt before reusing anything from a previous producer.
            require(len(reader.read_points(1)) == 1, "Missing LAZ points")
            return
        count = sum(len(chunk) for chunk in reader.chunk_iterator(CHUNK_POINTS))
        require(count == header.point_count, "Incomplete point stream")


def _acquire(path, job, plan, layout):
    # The legacy downloader sees only a new private path, never a cache hit.
    require(
        lc.download(job["sheet"], path, opener=_open) == "downloaded",
        "Unexpected cache hit",
    )
    _validate_stream(path, cached=False)
    return pool.receipt(
        plan, layout, job, "downloaded", file_hash(path), path.stat().st_size
    )


def _publish(pending):
    # Link without clobber under the pool lock. A crash between links leaves an
    # unmatched file that the next invocation refuses. Roll back ordinary errors.
    with ExitStack() as rollback:
        for src, dest in pending:
            os.link(src, dest)
            rollback.callback(dest.unlink)
        rollback.pop_all()


def _identity(revision, epoch, sheets):
    scope = {"revision": revision, "batches": [{"params": {"epoch": epoch}}]}
    layout = {"revision": fingerprint({"catalog": revision, "epoch": epoch})}
    return scope, layout, pool.jobs(scope, sheets)


def _regular(path):
    # Open once without following the leaf. A replaced cache path cannot
    # redirect the subsequent read, and a FIFO must not block this process.
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise ValueError("Expected regular LAZ cache file")
    return os.fdopen(fd, "rb")


# Headroom for filesystem overhead and concurrent activity. This is not a
# reservation or an estimate for the subsequent terrain and cloud outputs.
SNAPSHOT_RESERVE = 256 * 1024 * 1024


def _check_assignment(plan, admitted):
    """Undo only staging annotations, then verify the exact admission encoding."""
    original = deepcopy(plan)
    for key in ("sourceReceipts", "receiptsSHA256", "sourceEpoch", "cacheDirectory"):
        original.pop(key, None)
    original.pop("admittedPlanSHA256", None)
    for tile in original["tiles"]:
        tile["status"] = "sources-planned"
    for source in original["sources"]:
        require(
            source.pop("cacheStatus", None) in ("cached", "downloaded"),
            "Bad cache status",
        )
    if "region" in original or "admittedPlanSHA256" in plan or admitted is not None:
        require(
            isinstance(admitted, str)
            and HASH.fullmatch(admitted)
            and "region" in original
            and admitted == fingerprint(original)
            and plan.get("admittedPlanSHA256", admitted) == admitted,
            "Missing or inconsistent external admitted plan digest",
        )

    # Also protect unnamed receipt-based jobs. Every sheet intersecting a
    # tile's halo must occur exactly once in the canonical sorted order.
    for tile in original["tiles"]:
        expected = sorted(
            s["id"]
            for s in original["sources"]
            if lc.overlaps(s["bounds"], tile["processingBounds"])
        )
        require(
            tile["sourceSheets"] == expected, "Incorrect per-sector sheet assignment"
        )


def snapshot(plan, sources, cache, target, pin, admitted_plan_sha256=None):
    """Copy into the private run directory and authenticate that exact copy.

    Call only after check_plan has validated IDs and canonical filenames.
    Neither the plan nor a sidecar is a trusted source of the external pin.
    """
    records = plan.get("sourceReceipts")
    epoch = plan.get("sourceEpoch")
    require(isinstance(pin, str) and HASH.fullmatch(pin), "Missing or invalid external receipt pin")
    require(isinstance(records, dict) and records.keys() == sources.keys()
            and pin == plan.get("receiptsSHA256") == fingerprint(records),
            "Receipt set differs from trusted pin")
    require(isinstance(epoch, str) and epoch.strip()
            and all(t["status"] == "inputs-staged" for t in plan["tiles"]),
            "Expected a staged source epoch")
    _check_assignment(plan, admitted_plan_sha256)
    revision = next(iter(records.values()))["planRevision"]
    sheets = [{k: v for k, v in src.items() if k != "cacheStatus"} for src in sources.values()]
    scope, layout, jobs = _identity(revision, epoch, sheets)
    require(not cache.is_symlink(), "Linked LAZ cache")
    verified = [pool.validate_receipt(scope, layout, j, records[j["id"]]) for j in jobs]
    required = sum(record["bytes"] for record in verified) + SNAPSHOT_RESERVE
    require(shutil.disk_usage(target.parent).free >= required,
            f"Insufficient scratch space for LAZ snapshot: need {required} bytes")
    target.mkdir(mode=0o700)
    for record in verified:
        sid = record["id"]
        src = cache / record["filename"]
        marker = cache / (src.name + ".receipt.json")
        require(not src.is_symlink() and not marker.is_symlink() and marker.is_file(),
                "Missing or linked LAZ receipt pair")
        with _regular(marker) as stream:
            require(json.load(stream) == record, "Inconsistent LAZ receipt")
        dest = target / src.name
        with _regular(src) as stream, dest.open("xb") as copy:
            require(os.fstat(stream.fileno()).st_size == record["bytes"], "LAZ size mismatch")
            remaining = record["bytes"]
            while remaining:
                chunk = stream.read(min(remaining, 1 << 20))
                require(chunk, "Truncated LAZ during snapshot")
                copy.write(chunk)
                remaining -= len(chunk)
            require(not stream.read(1), "LAZ grew during snapshot")
        require(pool.check_bytes(dest, record), f"LAZ size or digest mismatch for {sid}")
    return target


def stage(plan, catalog, cache, epoch=None, pin=None, *, output=None, admitted_plan_sha256=None):
    require(
        catalog["source"] == SOURCE and catalog["crs"] == lc.CRS,
        "Wrong municipal source",
    )
    require(pin is None or HASH.fullmatch(pin), "Invalid receipt pin")
    revision = fingerprint(catalog)
    if epoch is None:
        epoch = revision
    require(isinstance(epoch, str) and epoch.strip(), "Missing source epoch")
    staged = deepcopy(plan)
    _, sources = check_plan(staged)
    if admitted_plan_sha256 is not None:
        require("region" in staged and admitted_plan_sha256 == fingerprint(staged),
                "Download differs from admitted plan")
        staged["admittedPlanSHA256"] = admitted_plan_sha256
    require(
        all(t["status"] == "sources-planned" for t in staged["tiles"]),
        "Unresolved sources",
    )
    expected = [
        dict(s, filename=lc.filename(s["id"]))
        for s in catalog["sheets"]
        if s["id"] in sources
    ]
    require(staged["sources"] == expected, "Descriptor differs from catalog")
    for sheet in expected:
        lc.check_bounds(sheet["bounds"])
        validate_sheet_url(sheet["id"], sheet["url"])

    # Catalog and epoch, not the region requesting a subset, identify each job.
    scope, layout, jobs = _identity(revision, epoch, expected)
    if output is not None:
        require(not output.resolve().is_relative_to(cache.resolve()), "Plan inside LAZ cache")
    require(
        not cache.is_symlink()
        and cache.resolve() != lc.config.LIDAR_DIR.resolve()
        and not (cache / ".lock").is_symlink(),
        "Unsafe cache",
    )
    receipts = {}
    missing = []
    with lock(cache), TemporaryDirectory(dir=cache) as tmp:
        for job in jobs:
            sid = job["id"]
            path = cache / job["sheet"]["filename"]
            marker = cache / (path.name + ".receipt.json")
            require(
                not path.is_symlink() and not marker.is_symlink(), "Linked cache entry"
            )
            if not path.exists() and not marker.exists():
                missing.append((job, path, marker))
                continue
            require(path.is_file() and marker.is_file(), "Incomplete LAZ/receipt pair")
            require(pin is not None, "Cache reuse requires an external receipt pin")
            receipt = pool.validate_receipt(scope, layout, job, read(marker))
            require(
                pool.check_bytes(path, receipt),
                f"LAZ size or digest mismatch for {sid}",
            )
            receipts[sid] = receipt
            sources[sid]["cacheStatus"] = "cached"

        pending = []
        for job, path, marker in missing:
            raw = Path(tmp) / path.name
            record = Path(tmp) / marker.name
            receipt = _acquire(raw, job, scope, layout)
            receipts[job["id"]] = pool.validate_receipt(scope, layout, job, receipt)
            lc.write_json(record, receipt)
            pending.extend([(raw, path), (record, marker)])
            sources[job["id"]]["cacheStatus"] = "downloaded"

        sha = fingerprint(receipts)
        require(pin is None or pin == sha, "Receipt set differs from trusted pin")
        for source in sources.values():
            if source["cacheStatus"] == "cached":
                _validate_stream(cache / source["filename"], cached=True)
        for tile in staged["tiles"]:
            tile["status"] = "inputs-staged"
        staged.update(
            cacheDirectory=str(cache.resolve()),
            sourceEpoch=epoch,
            sourceReceipts=receipts,
            receiptsSHA256=sha,
        )
        if output is None:
            _publish(pending)
        else:
            # Stage on each destination filesystem. Link the plan last,
            # without replacing a concurrent producer's output. Roll back
            # only the new links of this invocation on ordinary failure.
            output.parent.mkdir(parents=True, exist_ok=True)
            with TemporaryDirectory(dir=output.parent) as folder:
                prepared = Path(folder) / "plan.json"
                lc.write_json(prepared, staged)
                _publish([*pending, (prepared, output)])
    return staged
