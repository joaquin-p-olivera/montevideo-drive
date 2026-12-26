"""Resume metadata-only catalog discovery for a sealed regional gap report."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
import csv
from datetime import datetime, timezone
from http.client import HTTPException
import logging
from pathlib import Path
from time import sleep

import regional_adaptive_sources as sources
from regional_campaign import atomic, seal
from regional_pbr_context import verify
from regional_world import digest, encoded, index_of, read, require, tile_bounds


def verified(path):
    data = read(path)
    revision = data.pop("revision")
    require(revision == digest(encoded(data)), "Damaged catalog input")
    return dict(data, revision=revision)


def probe(provider, sid, bounds, bbox):
    try:
        result = getattr(sources, provider)(bounds, bbox, references=True)
    except (HTTPException, OSError, ValueError, TypeError, KeyError, IndexError, AttributeError) as exc:
        logging.warning("%s %s failed (%s)", sid, provider, type(exc).__name__)
        result = {"status": "unavailable"}
    return dict(result, checkedUTC=datetime.now(timezone.utc).isoformat())


def discover(folder, out, *, batch_size=12):
    gaps = verified(folder/"gaps.json")
    index = read(folder/"index"/"index.json")
    verify(index, "regional-front-index")
    require(gaps["kind"] == "photo-gaps" and gaps["schemaVersion"] == 1
            and gaps["index"] == index["revision"] and gaps["observations"] == index["observationRevision"],
            "Gap report does not match index")
    ids = sources.candidates(gaps)
    owners = {t["id"] for t in index["tiles"]}
    require(len(ids) == len(set(ids)) == gaps["summary"]["reviewSources"]
            and set(ids) <= owners and 1 <= batch_size <= 12, "Invalid source queue")
    return scan(gaps, ids, out, batch_size)


def street_queue(folder, out, integration):
    survey = verified(folder/"survey.json")
    gaps = verified(folder/"complementary.json")
    ids = [z["sector"] for z in gaps["zones"]]
    require(survey["kind"] == "street-survey" and not survey["failures"]
            and gaps["job"] == survey["job"] and gaps["job"]["integration"] == integration
            and len(ids) == len(set(ids)) == survey["totals"]["complementarySectors"]
            and set(ids) <= survey["sectors"].keys()
            and all(survey["totals"][k] == v for k, v in gaps["totals"].items()),
            "Invalid street source queue")
    for sid in ids:
        index_of(sid)
    return scan(gaps, ids, out, 12)


def scan(gaps, ids, out, batch_size, *, max_failures=None):
    out.mkdir(parents=True, exist_ok=True)
    receipt = out/"catalog.json"
    providers = ("commons", "panoramax")
    sectors = {}
    if receipt.exists():
        prior = verified(receipt)
        require(prior["kind"] == "catalog-review" and prior["reviewOnly"] is True
                and prior["gaps"] == gaps["revision"] and prior["schemaVersion"] == 1
                and prior["limit"] == sources.LIMIT, "Use a fresh folder for this survey")
        sectors = prior["sectors"]
        require(sectors.keys() <= set(ids), "Unexpected sector in catalog")
    totals, failures = Counter(), Counter()

    def save():
        atomic(receipt, seal(dict(schemaVersion=1, kind="catalog-review", gaps=gaps["revision"],
                                  limit=sources.LIMIT, reviewOnly=True, sectors=sectors)))

    # Two providers run concurrently. Each provider has at most one active
    # request and retains its own delay. Resume only missing or failed probes.
    with ThreadPoolExecutor(max_workers=2) as pool:
        for start in range(0, len(ids), batch_size):
            logging.info("Reviewing owners %d to %d of %d", start+1, min(start+batch_size, len(ids)), len(ids))
            for sid in ids[start:start+batch_size]:
                w, s, e, n = tile_bounds(*index_of(sid))
                bounds = w-45, s-45, e+45, n+45
                bbox = [round(v, 6) for v in sources.INVERSE.transform_bounds(*bounds)]
                row = sectors.setdefault(sid, {"bbox": bbox})
                require(row["bbox"] == bbox, "Catalog bounds changed")
                tasks = {}
                for p in providers:
                    if row.get(p, {}).get("status") in ("ok", "capped"):
                        continue
                    if max_failures and failures[p] >= max_failures:
                        # A sustained outage must not exhaust the integration job's time budget.
                        row.setdefault(p, dict(status="deferred", checkedUTC=None))
                        continue
                    tasks[pool.submit(probe, p, sid, bounds, bbox)] = p
                for task in as_completed(tasks):
                    p = tasks[task]
                    row[p] = task.result()
                    failures[p] = failures[p]+1 if row[p]["status"] == "unavailable" else 0
                    save()
                totals.update((p, row[p]["status"]) for p in providers)
    save()
    summary = {}
    for p in providers:
        records = [row[p] for row in sectors.values()]
        unique = {r["id"] for record in records for r in record.get("references", [])}
        headings = {r["id"] for record in records for r in record.get("references", []) if r["headingTag"]}
        labeled = {r["id"] for record in records for r in record.get("references", [])
                   if r["licenseLabel"] in sources.LABELS}
        oriented = {r["id"] for record in records for r in record.get("references", [])
                    if r["licenseLabel"] in sources.LABELS and r["headingTag"]}
        summary[p] = dict(withKnownLabel=len(labeled), labeledWithHeading=len(oriented),
                          status=Counter(r["status"] for r in records),
                          sectorsWithResults=sum(bool(r.get("references")) for r in records),
                          distinctReferences=len(unique), withHeading=len(headings))
    atomic(out/"summary.json", seal(dict(catalog=verified(receipt)["revision"], providers=summary)))
    with (out/"review.csv").open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["sector", "provider", "status", "checkedUTC", "reference", "licenseLabel", "headingTag", "reviewPage"])
        for sid in ids:
            for p in providers:
                result = sectors[sid][p]
                for item in result.get("references") or [{}]:
                    ref = p+":"+item["id"] if item else ""
                    page = "https://commons.wikimedia.org/?curid="+item["id"] if item and p == "commons" else ""
                    writer.writerow([sid, p, result["status"], result["checkedUTC"], ref,
                                     item.get("licenseLabel", ""), item.get("headingTag", ""), page])
    logging.info("Catalog status %s", totals)
    return sectors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", required=True, type=Path)
    parser.add_argument("--street-integration", help="Use a completed street survey instead of regional gaps")
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    def collect():
        if args.street_integration:
            return street_queue(args.seed, args.out, args.street_integration)
        return discover(args.seed, args.out)

    results = collect()
    if any(row[p]["status"] == "unavailable" for row in results.values() for p in ("commons", "panoramax")):
        logging.info("Retrying failed probes only")
        sleep(10)
        collect()
