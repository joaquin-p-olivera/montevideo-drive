"""Compare identical samples before and after applying neighborhood architecture."""
import argparse
from collections import Counter
import logging
from pathlib import Path
from tempfile import TemporaryDirectory

import regional_fronts_preview
from regional_campaign import atomic
from regional_neighborhoods import checked
from regional_pbr_context import verify
from regional_world import digest, index_of, read, require


def sample(index, folder, plans, limit):
    """Greedily cover different typologies with a bounded set of real owner tiles."""
    options = {}
    for entry in index["tiles"]:
        sid = entry["id"]
        index_of(sid)
        path = folder/(sid+".json")
        require(digest(path.read_bytes()) == entry["sha256"], "Damaged front index")
        rows = [r for r in read(path)["buildings"] if r["fronts"]][:limit]
        options[sid] = Counter(plans[r["id"]][k] for r in rows for k in ("typology", "context"))
    pending = {plan[k] for plan in plans.values() for k in ("typology", "context")}
    selected = []
    while pending and len(selected) < 8:
        def score(sid):
            counts = options[sid]
            return len(pending.intersection(counts)), sum(min(3, counts[k]) for k in pending), sid

        best = max(options, key=score)
        if not pending.intersection(options[best]):
            break
        selected.append(best)
        pending.difference_update(options[best])
    require(selected, "No architecture samples")
    return selected


def compare(before, after, report):
    for data in (before, after):
        verify(data, "regional-front-preview")
        require(data["indexRevision"] == report["indexRevision"], "Changed sample index")
    require(after["architectureRevision"] == report["revision"]
            and len(before["tiles"]) == len(after["tiles"]), "Changed sample set")
    totals = Counter()
    types = set()
    for old, new in zip(before["tiles"], after["tiles"]):
        require(old["id"] == new["id"] and old["lods"]["far"] == new["lods"]["far"]
                and len(old["walls"]) == len(new["walls"]), "Changed far LOD or wall set")
        for key in ("triangles", "bytes", "primitives"):
            totals["baseline-"+key] += old["lods"]["near"][key]
            totals["local-"+key] += new["lods"]["near"][key]
        for a, b in zip(old["walls"], new["walls"]):
            require(all(a[k] == b[k] for k in ("wallId", "buildingId", "appearanceSource", "material",
                                               "confidence", "tintSRGB", "sizeM", "baseLocal", "right")),
                    "Changed wall or evidence")
            plan = report["buildings"][b["buildingId"]]
            require(all(b["architecture"][k] == v for k, v in plan.items()), "Mismatched building plan")
            types.add(plan["typology"])
            require(len(a["openings"]) == len(b["openings"]), "Changed opening count")
            for original, current in zip(a["openings"], b["openings"]):
                require(all(original[k] == current[k] for k in ("kind", "status", "rectM")), "Moved opening")
                if original["status"] == "candidate":
                    require(original == current, "Changed photo candidate")
                    totals["candidates"] += 1
            totals["measured"] += a["appearanceSource"] == "mapillary"
            totals["walls"] += 1
    return dict(totals=totals, typologies=sorted(types), tiles=[t["id"] for t in after["tiles"]])


def inspect(root, revision, folder, estimates, architecture, out):
    index = read(folder/"index.json")
    verify(index, "regional-front-index")
    report = checked(architecture, index)
    limit = 30
    selected = sample(index, folder, report["buildings"], limit)
    args = dict(root=root, revision=revision, folder=folder, estimates=estimates, requested=selected, limit=limit)
    with TemporaryDirectory() as temp:
        baseline = regional_fronts_preview.preview(out=Path(temp)/"base", **args)
        preview = regional_fronts_preview.preview(out=out, architecture=architecture, **args)
        return compare(baseline, preview, report)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("world", "index", "estimates", "architecture", "out"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--revision", required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    result = inspect(args.world, args.revision, args.index, args.estimates, args.architecture, args.out)
    atomic(args.out/"comparison.json", result)
    logging.info("Architecture sample %s", result)
