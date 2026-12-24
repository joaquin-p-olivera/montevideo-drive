"""Restore a campaign checkpoint on a clean runner and summarize its verified coverage."""
import argparse
from collections import Counter
import logging
from pathlib import Path
import tempfile

from regional_campaign import atomic, stats
from regional_expansion_campaign import restore
from regional_growth import neighbors
from regional_world import read, require


def coverage(world, added):
    tiles = world["tiles"]
    cells = {tuple(t["index"]) for t in tiles}
    require(len(cells) == len(tiles) and added <= {t["id"] for t in tiles}, "Invalid coverage")
    pending = [cells.pop()]
    for cell in pending:
        for n in neighbors(cell):
            if n in cells:
                cells.remove(n)
                pending.append(n)
    require(not cells, "Disconnected world")

    def totals(rows):
        return {key: sum(t["coverage"][key] for t in rows)
                for key in ("buildings", "props", "terrainKnown", "terrainTotal")}

    return dict(sectors=len(tiles), areaM2=len(tiles)*world["grid"]["tileSizeMeters"]**2,
                regions=len(world["regions"]), total=totals(tiles),
                added=totals([t for t in tiles if t["id"] in added]))


def inspect(bundle, certificate, out):
    out.mkdir(parents=True)
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        seed, plan, receipt = restore(bundle, Path(tmp)/"world", certificate)
        world = read(seed.world/"world.json")
        added = {sid for h in receipt["history"] for sid in h["added"]}
        report = coverage(world, added)
        ge, pe = read(bundle/"ge.json"), read(bundle/"pe.json")
        preview = read(bundle/"preview/facades.json")
        require(not added.intersection(ge["missingSectors"]) and preview["revision"] == pe["facadeRevision"]
                and {t["id"] for t in preview["tiles"]} == added
                and all(set(t["lods"]) == {"near", "far"} for t in preview["tiles"]),
                "Incomplete inspection coverage")
        counts = Counter()
        for tile in pe["tiles"]:
            counts.update(tile["propsByKind"])
        evidence = [row for row in read(seed.observations)["tiles"] if row["tile"] in added]
        proofs = [h["verification"] for h in receipt["history"]]
        require(all(sum(p[field] for p in proofs) == report["added"][key]
                    for field, key in (("addedProps", "props"), ("addedBuildings", "buildings")))
                and sum(counts.values()) == report["added"]["props"], "Inconsistent expansion counts")
        report.update(worldRevision=seed.revision, certificate=certificate, complete=receipt["complete"],
                      archiveBytes=(bundle/"world.zip").stat().st_size, files=len(receipt["files"]),
                      propsByKind=counts, photos=stats(evidence), surveyedSectors=len(evidence),
                      facades=preview["stats"], navigation=ge["stats"], repairs=plan.get("repairs", []),
                      routePeakBytes=max(p["browserRoute"]["residentAndReservedBytes"]["maximum"] for p in proofs),
                      batches=[p["totalTiles"] for p in proofs], fronts=read(seed.index)["totals"])
        atomic(out/"summary.json", report)
        atomic(out/"certificate.json", receipt)
        logging.info("Verified %d connected sectors for %s", report["sectors"], seed.revision)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--certificate", required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    inspect(args.checkpoint, args.certificate, args.out)
