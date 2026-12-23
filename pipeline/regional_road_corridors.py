"""Publish corridor supplements and a like-for-like comparison with the stage 10.2 review."""
import argparse
from collections import Counter, defaultdict
import gzip
import json
import logging
import math
from pathlib import Path
import tempfile

import shapely as geo

from regional_road_corridor_lines import chains, detect
from regional_road_corridor_sites import enrich, sites
from regional_road_refinement import refine, totals
from regional_road_review import load_pack
from regional_road_samples import attach
from regional_world import digest, encoded, read, require

REFERENCE = Path(__file__).parent/"reference"/"signals.json"


def validate(pack, scan):
    revision = scan.pop("revision")
    require(scan["kind"] == "road-corridor-scan" and scan["schemaVersion"] == 1
            and scan["reviewRevision"] == pack["revision"] and digest(encoded(scan)) == revision,
            "Mismatched corridor scan")
    records = scan["tiles"]
    expected = {t["id"]: t["image"] for t in pack["tiles"] if t["image"]}
    require(set(records) == set(expected) and all(sid == t["id"] and t["image"] == expected[sid]
            for sid, t in records.items()), "Missing or changed corridor inputs")
    return revision, records


def geometry(item):
    shape = geo.MultiLineString(item["pathsXY"])
    require(not shape.is_empty and shape.is_valid and math.isfinite(shape.length)
            and all(line.length > 0 for line in shape.geoms), "Invalid measured paths")
    return shape


def overlaps(shape, other):
    """Reject substantial shared paint, while allowing transverse point contacts."""
    if shape.distance(other) > .55:
        return False
    shorter = min(shape.length, other.length)
    return shape.buffer(.55, cap_style="flat").intersection(other).length >= .45*shorter


def select(baseline, proposals):
    """Give baseline paint priority, then prefer stronger and longer measured geometry."""
    shapes, keys, centers = [], [], []
    original_zebras = {}
    for sid, tile in baseline.items():
        for item in tile["paint"]+tile["zebras"]:
            if item["status"] != "candidate":
                continue
            if "probeIndex" in item:
                original_zebras[sid, tuple(item["source"])] = len(keys)
            shapes.append(geometry(item))
            keys.append(item["id"] if "id" in item else f'{sid}/zebra/{item["probeIndex"]}')
            centers.append(geo.Point(item["worldXY"]) if "probeIndex" in item else None)
    ranked = []
    for sid, item in proposals:
        shape = geometry(item)
        item["id"] = digest(encoded([sid, item]))[:24]
        ranked.append((item["confidence"] != "strong", -shape.length, item["id"], sid, item, shape))
    ranked.sort(key=lambda r: r[:3])
    start = len(keys)
    for _, _, key, _, item, shape in ranked:
        keys.append(key)
        shapes.append(shape)
        centers.append(geo.Point(item["worldXY"]) if item["kind"] in ("paired", "zebra") else None)
    require(len(keys) == len(set(keys)), "Duplicate geometry IDs")
    tree = geo.STRtree(shapes)
    site_tree = geo.STRtree(centers)
    selected = set(range(start))
    additions = defaultdict(list)
    for i, (_, _, _, sid, item, shape) in enumerate(ranked, start):
        conflicts = {keys[j] for j in tree.query(shape, predicate="dwithin", distance=.55)
                     if j in selected and overlaps(shape, shapes[j])}
        if centers[i] is not None:
            conflicts.update(keys[j] for j in site_tree.query(centers[i], predicate="dwithin", distance=3)
                             if j in selected)
        if item["kind"] == "zebra":
            original = original_zebras.get((sid, tuple(item["source"])))
            if original is not None:
                previous = shapes[original]
                # A replacement must retain each measured core on its own stripe.
                if (len(shape.geoms) == len(previous.geoms) and shape.length > previous.length+.2
                        and all(old.difference(new.buffer(.003)).is_empty
                                for old, new in zip(previous.geoms, shape.geoms))):
                    conflicts.discard(keys[original])
                    item.update(replaces=keys[original], extensionM=round(shape.length-previous.length, 3))
        if item["kind"] == "dashed" and (item["pulseCount"] < 4 or item["color"] != "white"):
            item.update(status="review-cadence")
        elif conflicts:
            item.update(status="review-overlap", conflicts=sorted(conflicts))
        else:
            selected.add(i)
            item.update(status="candidate")
        if i not in selected:
            item["confidence"] = "review"
            item.pop("pathsXY")
            item.pop("replaces", None)
            item.pop("extensionM", None)
        additions[sid].append(item)
    return additions


def compare(tiles, records, reference):
    baseline = {t["id"]: t for t in refine(tiles)}
    before = totals(list(baseline.values()))
    metrics = Counter(sectors=len(tiles), scanned=len(records))
    proposals = [row for chain in chains(records) for row in detect(chain, metrics)]
    for tile in tiles:
        if tile["id"] in records:
            proposals.extend(sites(tile, records[tile["id"]]))
    additions = select(baseline, proposals)
    enrich(tiles, records, baseline, additions, reference)
    output = []
    for sid, base in baseline.items():
        diagnostics = base["controlReviews"]
        metrics.update("control/"+d["evidence"] for d in diagnostics)
        for item in additions[sid]:
            if item["status"] != "candidate":
                metrics[item["status"]] += 1
                continue
            metrics["confidence/"+item["confidence"]] += 1
            if "replaces" in item:
                metrics["extendedZebras"] += 1
                metrics["extendedMillimetres"] += round(item["extensionM"]*1000)
                continue
            metrics["added/"+item["kind"]] += 1
            if item["kind"] == "zebra":
                metrics["added/stripeCores"] += len(item["pathsXY"])
            if len(item.get("parts", [])) > 1:
                metrics["crossSectorAdditions"] += 1
        output.append(dict(id=sid, image=base["image"], origin=base["origin"], inspectionOnly=True,
                           additions=additions[sid], controlReviews=diagnostics))
    comparison = {}
    for kind, name, factor in (("solid", "candidate/solid", 1), ("dashed", "candidate/dashed", 1),
                               ("stop-line", "candidate/stop-line", 1), ("paired", "candidate/crossing-line", 2),
                               ("zebra", "zebra/candidate", 1), ("stripeCores", "stripeCores", 1)):
        old = before.get(name, 0)
        require(old % factor == 0, "Unpaired crossing boundary")
        delta = metrics["added/"+kind]
        comparison[kind] = dict(baseline=old//factor, additional=delta, combined=old//factor+delta)
    return output, comparison, dict(metrics)


def publish(pack_path, out, scan_path=None, samples=None):
    require(not out.exists(), "Use a fresh corridor directory")
    pack = load_pack(pack_path)
    sample_revision = attach(pack, samples) if samples else None
    if scan_path:
        with gzip.open(scan_path, "rb") as stream:
            revision, records = validate(pack, json.load(stream))
    else:
        revision = None
        records = {t["id"]: t["corridor"] for t in pack["tiles"] if "corridor" in t}
        require(all(t["corridor"]["id"] == t["id"] and t["corridor"]["image"] == t["image"]
                    for t in pack["tiles"] if "corridor" in t), "Unexpected inline scan")
    output, comparison, counts = compare(pack["tiles"], records, read(REFERENCE))
    manifest = dict(kind="regional-road-corridors", schemaVersion=1, inspectionOnly=True,
                    crs=pack["crs"], attribution=pack["attribution"], reviewRevision=pack["revision"],
                    scanRevision=revision, sampleRevision=sample_revision, referenceHash=digest(REFERENCE.read_bytes()),
                    comparison=comparison, totals=counts, tiles=[])
    out.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        stage = Path(tmp)/"corridors"
        stage.mkdir()
        for tile in output:
            raw = encoded(tile)
            (stage/(tile["id"]+".json")).write_bytes(raw)
            manifest["tiles"].append(dict(id=tile["id"], sha256=digest(raw)))
        manifest["revision"] = digest(encoded(manifest))
        (stage/"index.json").write_bytes(encoded(manifest))
        stage.rename(out)
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("pack", "scan", "samples", "out"):
        parser.add_argument("--"+key, type=Path, required=key in ("pack", "out"))
    args = parser.parse_args()
    report = publish(args.pack, args.out, args.scan, args.samples)
    logging.info("Comparison %s, diagnostics %s", report["comparison"], report["totals"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
