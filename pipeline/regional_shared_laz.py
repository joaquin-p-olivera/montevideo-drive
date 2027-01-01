"""Offline comparison of LAZ observations across the admitted urban matrix."""

import json

import regional_batch_laz as batch
import regional_catalog_preflight as pf
import regional_source_pool as pool
from regional_world import digest, encoded, require


def verify_shared_receipts(catalog, plans, raw_by_region, pins, *, epoch=None):
    """Fail before composition if any admitted sheet has inconsistent evidence.

    Pass catalog and plans from trusted preflight replay. Transport exactly
    encoded(staged["sourceReceipts"]) per region, retaining raw bytes until
    this check. pins maps region names to independent receipts_<region> step
    outputs. Use the producer's reviewed epoch or its default catalog digest.
    Matching first observations do not establish municipal authenticity.
    """
    require(
        all(
            isinstance(m, dict) and m.keys() == pf.REGIONS.keys()
            for m in (plans, raw_by_region, pins)
        ),
        "Expected exactly the admitted regional matrix",
    )
    require(encoded(plans) == encoded(pf._plans(catalog)), "Regional plan mismatch")
    revision = digest(encoded(catalog))
    if epoch is None:
        epoch = revision
    require(isinstance(epoch, str) and epoch.strip(), "Invalid LAZ epoch")
    seen = {}
    for region in pf.REGIONS:
        raw = raw_by_region[region]
        require(
            isinstance(raw, bytes) and digest(raw) == pins[region],
            f"Untrusted receipt digest for {region}",
        )
        records = json.loads(raw)
        # Comparing original bytes also rejects duplicate JSON keys at any depth.
        require(
            isinstance(records, dict) and raw == encoded(records),
            f"Noncanonical receipts for {region}",
        )
        scope, layout, jobs = batch._identity(revision, epoch, plans[region]["sources"])
        require(
            len(jobs) == len(records) and records.keys() == {j["id"] for j in jobs},
            f"Wrong LAZ sheet set for {region}",
        )
        for job in jobs:
            sid = job["id"]
            record = records[sid]
            require(
                isinstance(record, dict)
                and type(record.get("schemaVersion")) is int
                and {"status", "sha256", "bytes"} <= record.keys(),
                f"Malformed LAZ receipt for {sid}",
            )
            pool.validate_receipt(scope, layout, job, record)
            require(
                seen.setdefault(sid, record) == record,
                f"Conflicting shared LAZ receipt for {sid} in {region}",
            )
