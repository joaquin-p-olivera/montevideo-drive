"""Restore a campaign checkpoint on a clean runner and summarize its verified coverage."""
import argparse
from collections import Counter
import logging
from pathlib import Path
import shutil
import tempfile

from regional_campaign import atomic, seal, stats
from regional_campaign_scale import progress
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


def check_facades(tiles, index, added):
    expected = {t["id"]: t["fronts"] for t in index["tiles"] if t["id"] in added}
    require(len(tiles) == len(added) and {t["id"] for t in tiles} == expected.keys() == added,
            "Facade owners differ")
    for tile in tiles:
        count = expected[tile["id"]]
        # The exporter writes no GLB for an owner with zero indexed street fronts.
        require(len(tile["walls"]) == count and set(tile["lods"]) == ({"near", "far"} if count else set()),
                f"Missing or unexpected facade geometry in {tile['id']}")
    return sorted(sid for sid, count in expected.items() if not count)


def inspect(bundle, certificate, out, *, rivera=False, recovery=False):
    out.mkdir(parents=True)
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        seed, plan, receipt = restore(bundle, Path(tmp)/"world", certificate)
        world = read(seed.world/"world.json")
        added = {sid for h in receipt["history"] for sid in h["added"]}
        report = coverage(world, added)
        ge, pe = read(bundle/"ge.json"), read(bundle/"pe.json")
        preview = read(bundle/"preview/facades.json")
        require(not added.intersection(ge["missingSectors"]) and preview["revision"] == pe["facadeRevision"],
                "Incomplete inspection coverage")
        index = read(seed.index)
        report["withoutStreetFronts"] = check_facades(preview["tiles"], index, added)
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
                      batches=[p["totalTiles"] for p in proofs], fronts=index["totals"])
        if recovery:
            from regional_recovery import generate
            from regional_recovery_photos import changes, inventory
            baseline = inventory(seed.index.parent, {t["id"] for t in world["tiles"]})
            camera = dict(selected=0, analyzed=0, worldRevision=seed.revision,
                          priorRevision=index["observationRevision"])
            result = generate(seed.world, world, certificate, changes(baseline, baseline, camera), out/"recovery")
            report["recovery"] = result["totals"]
            report["approvals"] = result["approvals"]
        if rivera:
            import regional_rivera
            regional_rivera.export(seed.world, world, index, certificate, out/"rivera")
        if plan["request"].get("targetTotal"):
            # Retain enough data to compare the new evidence with the parent without
            # downloading a second copy of every mesh and full incremental cache.
            totals = progress(plan, receipt)
            require(totals["reached"] == len(world["tiles"]) and
                    all(totals["camera"][k] == report["photos"][k] for k in ("analyzed", "selected")),
                    "Restored owner totals differ from certified history")
            atomic(out/"progress.json", seal(dict(kind="regional-expansion-progress", schemaVersion=1,
                                                  certificate=certificate, **totals)))
            shutil.copyfile(seed.world/"world.json", out/"world.json")
            (out/"index").mkdir()
            for name in ["observations.json", "plan.json", "index/index.json",
                         *(f"index/{sid}.json" for sid in sorted(added))]:
                shutil.copyfile(bundle/name, out/name)
        from regional_campaign_capacity import forecast
        atomic(out/"capacity.json", forecast(read(bundle/"territory.json"), receipt))
        atomic(out/"summary.json", report)
        atomic(out/"certificate.json", receipt)
        logging.info("Verified %d connected sectors for %s", report["sectors"], seed.revision)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--certificate", required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--rivera", action="store_true", help="Export the Rivera sector review pack")
    parser.add_argument("--recovery", action="store_true", help="Audit every sector without new imagery")
    args = parser.parse_args()
    inspect(args.checkpoint, args.certificate, args.out, rivera=args.rivera, recovery=args.recovery)
