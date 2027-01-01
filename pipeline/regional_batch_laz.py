"""Receipt-bound staging for regional_batch download only.

First acquisition in an empty cache records an observation, not a municipal
signature. Preserve receiptsSHA256 outside the cache in a trusted output.
Use that pin on every reuse and on cold recovery of an approved snapshot.
A changed source needs a reviewed new epoch in a fresh cache. Never repair
or replace an inconsistent cache in place.
"""

import os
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


def stage(plan, catalog, cache, epoch=None, pin=None):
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

    scope = {"revision": revision, "batches": [{"params": {"epoch": epoch}}]}
    jobs = pool.jobs(scope, expected)
    # The same municipal sheet can belong to Centro and Centro Este. Scope
    # schedule identity to this catalog and epoch, not the requesting subset.
    layout = {"revision": fingerprint({"catalog": revision, "epoch": epoch})}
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
        _publish(pending)

    for tile in staged["tiles"]:
        tile["status"] = "inputs-staged"
    staged.update(
        cacheDirectory=str(cache.resolve()),
        sourceEpoch=epoch,
        sourceReceipts=receipts,
        receiptsSHA256=sha,
    )
    return staged
