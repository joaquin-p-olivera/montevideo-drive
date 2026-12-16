"""Apply procedural weathering and exterior equipment to the #83 near LOD."""
import argparse
from collections import Counter
from copy import deepcopy
import logging
from pathlib import Path
import tempfile

from regional_pbr import export_tile
from regional_pbr_context import verify
from regional_pbr_details import fraction
from regional_pbr_utilities import fit
from regional_world import digest, encoded, index_of, read, require


def build(lab, out, survey=None):
    verify(lab, "regional-facade-lab")
    require(lab.get("detailRevision") == 1 and "finishRevision" not in lab, "Expected #83 detail lab")
    require(not out.exists(), "Choose a new output directory")
    walls = {w["wallId"]:w for t in lab["tiles"] for w in t["walls"]}
    if survey is not None:
        verify(survey, "regional-facade-survey")
        require(survey["detailRevision"] == lab["revision"] and survey["candidates"].keys() <= walls.keys(),
                "Stale facade survey")
    result = {**lab, "tiles":[], "finishRevision":1, "detailSource":lab["revision"],
              "surveyRevision":survey["revision"] if survey is not None else None}
    del result["revision"]
    primary = {}
    for wid, wall in sorted(walls.items()):
        bid = wall["buildingId"]
        if bid not in primary or wall["sizeM"][0] > walls[primary[bid]]["sizeM"][0]:
            primary[bid] = wid
    counts = Counter()
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        folder = Path(tmp)/"lab"
        folder.mkdir()
        for tile in lab["tiles"]:
            index_of(tile["id"])
            items = deepcopy(tile["walls"])
            for wall in items:
                wid, bid = wall["wallId"], wall["buildingId"]
                cues = survey["candidates"].get(wid, []) if survey is not None else []
                require(len({c["kind"] for c in cues}) == len(cues), "Repeated survey cue")
                for cue in cues:
                    require(cue["status"] == "candidate" and len(set(cue["imageIds"])) >= 2
                            and cue["kind"] in ("darkBase","condenser","verticalRun"), "Invalid cue")
                plan = fit(wall, cues, primary[bid] == wid, fraction)
                tone = next((c for c in cues if c["kind"] == "darkBase"), None)
                plan["weathering"] = {"wear":round(.20+.65*fraction(bid,"age"),3),
                                      "baseSource":"photo-candidate" if tone else "procedural"}
                if tone:
                    require(0 < tone["ratio"] < 1, "Invalid base ratio")
                    plan["weathering"].update(ratio=tone["ratio"], imageIds=tone["imageIds"])
                    counts["baseHints"] += 1
                wall["finish"] = plan
                counts.update(f["kind"] for f in plan["fixtures"])
                counts["roofEdges"] += int(plan["roofEdge"])
                counts["photoPlacements"] += sum(f["source"]=="photo-candidate" for f in plan["fixtures"])
            updated = export_tile(folder, tile, items)
            if items:
                require(updated["lods"]["far"] == tile["lods"]["far"], "Far LOD differs from detail export")
            result["tiles"].append(updated)
        result["finishCounts"] = dict(counts)
        result["revision"] = digest(encoded(result))
        (folder/"facades.json").write_bytes(encoded(result))
        folder.rename(out)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("details","out","survey"):
        parser.add_argument("--"+key, type=Path, required=key != "survey")
    args = parser.parse_args()
    report = build(read(args.details), args.out, read(args.survey) if args.survey else None)
    logging.basicConfig(level=logging.INFO)
    logging.info("Finish counts %s", report["finishCounts"])
