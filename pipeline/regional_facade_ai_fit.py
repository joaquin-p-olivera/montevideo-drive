"""Conservative AI-assisted inspection export. Never edit game assets or the upstream lab."""
import argparse
from collections import Counter
from copy import deepcopy
import logging
from pathlib import Path
import tempfile

from regional_facade_ai import MIN_SCORE, iou, plausible
from regional_pbr import conflicts, export_tile
from regional_pbr_context import verify
from regional_pbr_utilities import reserved, overlaps
from regional_world import digest, encoded, index_of, read, require


def check_clearance(wall):
    rects = [o.get("nearRectM",o["rectM"]) for o in wall["openings"]]
    if any(conflicts(a,b) for i,a in enumerate(rects) for b in rects[:i]):
        return False
    occupied = list(reserved(wall))
    for fixture in wall["finish"]["fixtures"]:
        if any(overlaps(fixture["rectM"], r) for r in occupied):
            return False
        occupied.append(fixture["rectM"])
    return True


def fit(wall, cue):
    """Apply only one-to-one matches. Keep masks and other projected features for human review."""
    kind = cue["kind"]
    width,height = wall["sizeM"]
    x,y,w,h = cue["rectM"]
    require(cue["status"] == "candidate" and len(set(cue["imageIds"])) == 2
            and cue["baselineM"] >= 2 and MIN_SCORE[kind] <= cue["minScore"] <= 1 and .45 <= cue["iou"] <= 1
            and plausible(kind, cue["rectM"]) and x >= 0 and x+w <= width+.002 and y+h <= height+.002,
            "Invalid AI candidate")
    if kind in ("balcony", "shopfront"):
        # A box doesn't establish depth or indicate which door is the entrance.
        return "review-depth"
    if kind == "condenser":
        slot = [round(x+w/2-.49,3),round(y+h/2-.39,3),.98,.78]
        if (slot[0] < .03 or slot[0]+.98 > width-.03 or slot[1] < 1.97 or slot[1]+.78 > height-.3
                or slot[1] < 3.36 and slot[1]+.78 > 3.15):
            return "clearance"
        fixtures = wall["finish"]["fixtures"]
        units = [f for f in fixtures if f["kind"]=="condenser"]
        if any(f["source"] != "procedural" for f in units):
            return "protected"
        original = list(fixtures)
        fixtures[:] = [f for f in fixtures if f["kind"]!="condenser"]
        fixtures.append({"kind":kind, "source":"ai-candidate", "rectM":slot, "imageIds":cue["imageIds"]})
        if check_clearance(wall):
            return "aligned" if units else "added"
        fixtures[:] = original
        return "clearance"

    if wall["reverseAlong"]:
        x = width-x-w
    # Doors remain grounded. Keep door hardware below the top of the panel.
    if kind == "door":
        h,y = max(2.25,h+y),0.
    rect = [round(x,3),y,w,round(h,3)]
    if min(x,width-x-w) < .14 or y+h > height-.32 or w < .5:
        return "clearance"
    candidates = []
    for opening in wall["openings"]:
        if opening["kind"] != kind:
            continue
        overlap = iou(rect, opening.get("nearRectM",opening["rectM"]))
        if overlap >= .25:
            candidates.append(opening)
    if len(candidates) != 1:
        return "ambiguous" if candidates else "unmatched"
    return place_opening(wall, candidates[0], rect, cue)


def place_opening(wall, o, rect, cue):
    """Commit a matched near-only rectangle if it preserves all protected geometry."""
    if (o["status"] != "procedural" or "placement" in o or "nearRectM" in o
            or o.get("feature") in ("shopfront","balcony")):
        return "protected"
    o["nearRectM"] = rect
    if not check_clearance(wall):
        del o["nearRectM"]
        return "clearance"
    o["nearPlacement"] = "ai-candidate"
    o["supportingImages"] = cue["imageIds"]
    return "aligned"


def build(lab, report, out):
    verify(lab, "regional-facade-lab")
    verify(report, "regional-facade-ai")
    ids = {w["wallId"] for t in lab["tiles"] for w in t["walls"]}
    require(lab.get("finishRevision")==1 and "aiRevision" not in lab
            and report["labRevision"] == lab["revision"] and report["candidates"].keys() <= ids,
            "Stale AI evidence")
    require(not out.exists(), "Choose a new preview folder")
    result = {**lab, "tiles":[], "aiRevision":report["revision"], "finishSource":lab["revision"]}
    del result["revision"]
    counts = Counter()
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        folder = Path(tmp)/"preview"
        folder.mkdir()
        for tile in lab["tiles"]:
            index_of(tile["id"])
            items = deepcopy(tile["walls"])
            for wall in items:
                decisions = []
                for cue in report["candidates"].get(wall["wallId"],[]):
                    action = fit(wall,cue)
                    decisions.append({**cue, "action":action})
                    counts[cue["kind"]+"-"+action] += 1
                if decisions:
                    wall["aiReview"] = decisions
            updated = export_tile(folder,tile,items)
            if items:
                require(updated["lods"]["far"] == tile["lods"]["far"], "Far LOD differs from #90")
            result["tiles"].append(updated)
        result["finishCounts"] = dict(lab["finishCounts"])
        result["finishCounts"]["condenser"] = sum(f["kind"]=="condenser" for t in result["tiles"]
                                                  for w in t["walls"] for f in w["finish"]["fixtures"])
        result["aiDecisions"] = dict(counts)
        result["revision"] = digest(encoded(result))
        (folder/"facades.json").write_bytes(encoded(result))
        folder.rename(out)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("lab","survey","out"):
        parser.add_argument("--"+key, type=Path, required=True)
    args = parser.parse_args()
    result = build(read(args.lab),read(args.survey),args.out)
    logging.basicConfig(level=logging.INFO)
    logging.info("AI placement decisions %s", result["aiDecisions"])
