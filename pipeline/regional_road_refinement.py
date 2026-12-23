"""Publish deterministic, inspection-only road geometry and diagnostics for PE."""
import argparse
from collections import Counter
import logging
from pathlib import Path
import tempfile

from regional_road_controls import inspect_controls
from regional_road_geometry import inspect_lines, reconcile, zebra_groups
from regional_road_review import load_pack
from regional_road_samples import attach
from regional_world import digest, encoded, require


def refine(tiles):
    rows = {r["id"]: r for tile in tiles for r in tile["paint"]}
    require(len(rows) == sum(len(t["paint"]) for t in tiles), "Duplicate paint id")
    items = {r["id"]: r for tile in tiles for r in inspect_lines(tile)}
    reconcile(rows, items)
    zebras = zebra_groups(tiles)
    controls = inspect_controls(tiles)
    for tile in sorted(tiles, key=lambda t: t["id"]):
        sid = tile["id"]
        yield dict(id=sid, origin=tile["origin"], image=tile["image"], inspectionOnly=True,
                   paint=[items[r["id"]] for r in tile["paint"]],
                   zebras=[zebras[sid, i] for i in range(len(tile["probes"])) if (sid, i) in zebras],
                   controlReviews=[controls[s["id"]] for s in tile["signs"] if s["id"] in controls])


def totals(tiles):
    counts = Counter(sectors=len(tiles), sectorsWithImage=sum(bool(t["image"]) for t in tiles))
    disputed = set()
    for tile in tiles:
        for row in tile["paint"]:
            counts["observations"] += 1
            counts["paint/"+row["status"]] += 1
            if row["status"] == "candidate":
                counts["candidate/"+row["kind"]] += 1
            if "observations" in row:
                counts["overlapGroupsCollapsed"] += 1
        for site in tile["zebras"]:
            counts["zebra/"+site["status"]] += 1
            counts["stripeCores"] += len(site.get("pathsXY", []))
        for review in tile["controlReviews"]:
            counts["control/"+review["decision"]] += 1
            if review["decision"] == "stop-yield-conflict":
                for n in review["candidates"]:
                    if n["kind"] != review["kind"]:
                        disputed.add(n["osmId"])
    return dict(counts, disputedOsmSites=len(disputed))


def publish(pack_path, out, samples=None):
    require(not out.exists(), "Use a fresh refinement directory")
    pack = load_pack(pack_path)
    sample_revision = attach(pack, samples) if samples else None
    tiles = list(refine(pack["tiles"]))
    counts = totals(tiles)
    counts["profiledLines"] = sum("profile" in r for t in pack["tiles"] for r in t["paint"])
    raw = pack["totals"]
    require(counts.get("observations", 0) == raw["lines"]
            and sum(len(t["zebras"]) for t in tiles) == raw.get("probe/zebra-candidate", 0)
            and sum(len(t["controlReviews"]) for t in tiles) ==
            raw.get("agreement/ambiguous", 0)+raw.get("agreement/review-stop-or-yield", 0),
            "Incomplete inspection coverage")
    manifest = dict(kind="regional-road-refinement", schemaVersion=1, inspectionOnly=True,
                    reviewRevision=pack["revision"], sampleRevision=sample_revision,
                    crs=pack["crs"], attribution=pack["attribution"], totals=counts, tiles=[])
    out.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        stage = Path(tmp)/"refinement"
        stage.mkdir()
        for tile in tiles:
            data = encoded(tile)
            (stage/(tile["id"]+".json")).write_bytes(data)
            manifest["tiles"].append(dict(id=tile["id"], sha256=digest(data)))
        manifest["revision"] = digest(encoded(manifest))
        (stage/"index.json").write_bytes(encoded(manifest))
        stage.rename(out)
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pack", type=Path, required=True)
    parser.add_argument("--samples", type=Path, help="Recovered profiles for a legacy review")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    logging.info("Inspection results %s", publish(args.pack, args.out, args.samples)["totals"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
